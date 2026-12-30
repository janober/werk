import {APICallError, RetryError} from 'ai';

import {
  contextOverflow,
  imageDecodeError,
  ModelCallError,
  providerMessage,
} from './errors.ts';
import {safetyPolicyError} from './safety.ts';

/**
 * Times one step is made again after the provider refused its images, each time without what the refusal was about. The
 * last goes without any, so an image never keeps a thread from being answered.
 */
export const MAX_IMAGE_RETRIES = 4;

/** Statuses a provider refuses a request's contents with, as opposed to the key, the rate or the provider itself. */
const REFUSED = new Set([400, 413, 422]);
/** Those, and what gateways answer when no provider of the model takes images. */
const IMAGE_REFUSED = new Set([...REFUSED, 404, 415]);

/** Where in the request a provider says the problem is, once `[3]` is written `.3`: "messages.60.content.0.image". */
const CONVERSATION_PATH = /\b(messages|input|contents)\.(\d+)((?:\.\w+)*)/;
/** How a refusal starts when it's about another part of the request, which no change to the conversation can fix. */
const OTHER_PATH =
  /^(?:tools|functions|system|model|max_(?:output_|completion_)?tokens|temperature|top_[pk]|thinking|reasoning|output_config|tool_choice|metadata)(?:\.[\w.]+)?\s*:/i;

/** Refusals some providers answer 400 for that are about the account or the model's name. */
const SETUP =
  /credit balance|billing|insufficient (?:credits|funds|quota)|api key|(?:valid|unknown|invalid) model|model\b.{0,80}\b(?:not found|does not exist)/i;

/** The AI SDK's own refusals to turn the conversation into a request, which it repeats for as long as it's unchanged. */
const PROMPT_ERRORS = new Set([
  'AI_InvalidPromptError',
  'AI_InvalidMessageRoleError',
  'AI_InvalidDataContentError',
  'AI_MessageConversionError',
  'AI_MissingToolResultsError',
  'AI_UnsupportedFunctionalityError',
]);

function unwrap(err: unknown): unknown {
  if (err instanceof ModelCallError) err = err.cause;

  return RetryError.isInstance(err) ? err.lastError : err;
}

/** The request field an OpenAI-style error names, e.g. `messages[3].content[1].image_url`. */
function paramOf(err: APICallError): string | undefined {
  const param = (err.data as {error?: {param?: unknown}} | undefined)?.error
    ?.param;

  return typeof param === 'string' && param ? param : undefined;
}

/**
 * Whether the provider refused the request over an image in it: one it can't read, one too large, or any at all, when
 * the model takes none.
 */
export function imageRefusal(err: unknown): boolean {
  if (safetyPolicyError(err)) return false;
  if (imageDecodeError(err)) return true;
  const e = unwrap(err);
  if (!APICallError.isInstance(e) || !IMAGE_REFUSED.has(e.statusCode ?? 0))
    return false;

  return /image/i.test(
    `${providerMessage(e)} ${paramOf(e) ?? ''} ${e.responseBody ?? ''}`,
  );
}

/** The part of the conversation a refusal names, as it was sent, with everything it's inside of, innermost first. */
function namedPart(
  err: APICallError,
): {trail: unknown[]; latest: boolean} | undefined {
  // Only the provider's own words: a path a gateway passes on is one into the request it made of ours.
  const path = CONVERSATION_PATH.exec(
    `${providerMessage(err)} ${paramOf(err) ?? ''}`.replace(
      /\.?\[(\d+)\]/g,
      '.$1',
    ),
  );

  if (!path) return undefined;
  const body = err.requestBodyValues as Record<string, unknown> | undefined;
  const list = body?.[path[1]!];
  const index = Number(path[2]);
  if (!Array.isArray(list) || list[index] === undefined)
    return {trail: [], latest: false};
  const trail: unknown[] = [list[index]];

  for (const key of path[3]!.split('.').filter(Boolean)) {
    const at = trail[0];
    const next =
      at && typeof at === 'object'
        ? (at as Record<string, unknown>)[key]
        : undefined;

    if (next !== undefined) trail.unshift(next);
    // Anthropic also names the kind of each part on the way (`content.0.image.source`), which isn't a field.
    else if (/^\d+$/.test(key)) break;
  }

  return {trail, latest: index === list.length - 1};
}

/** The base64 data anywhere in a part of a request, without a data URL's prefix. */
function base64In(value: unknown): string[] {
  if (typeof value === 'string') {
    const data = value.replace(/^data:[\w.+-]+\/[\w.+-]+;base64,/, '');

    return data.length >= 32 && /^[A-Za-z0-9+/]{32}/.test(data) ? [data] : [];
  }

  return value && typeof value === 'object'
    ? Object.values(value).flatMap(base64In)
    : [];
}

/**
 * The bytes of the one file the refusal names, as they were sent. Undefined when it names none, or something with
 * several files in it.
 */
export function namedFile(err: unknown): Buffer | undefined {
  if (safetyPolicyError(err)) return undefined;
  const e = unwrap(err);
  if (!APICallError.isInstance(e) || !REFUSED.has(e.statusCode ?? 0))
    return undefined;

  for (const part of namedPart(e)?.trail ?? []) {
    const found = base64In(part);
    if (found.length === 1) return Buffer.from(found[0]!, 'base64');
    if (found.length > 1) return undefined;
  }

  return undefined;
}

/**
 * Whether a request was refused for what the conversation holds, so sending it again would fail the same way for good:
 * `history` when the error says so, `unclear` when it doesn't say what was wrong or names the newest message, which may
 * be the only one at fault. Undefined for anything else: the key, the account, a tool's definition, a passing failure.
 */
export function historyRefusal(
  err: unknown,
): 'history' | 'unclear' | undefined {
  if (safetyPolicyError(err) || contextOverflow(err)) return undefined;
  const e = unwrap(err);
  if (e instanceof Error && PROMPT_ERRORS.has(e.name)) return 'history';
  if (!APICallError.isInstance(e) || !REFUSED.has(e.statusCode ?? 0))
    return undefined;
  const said = providerMessage(e);
  if (SETUP.test(said)) return undefined;
  const named = namedPart(e);
  if (named) return named.latest ? 'unclear' : 'history';
  const param = paramOf(e);
  if (param)
    return /^(?:messages|input|contents)\b/.test(param) ? 'unclear' : undefined;

  return OTHER_PATH.test(said) ? undefined : 'unclear';
}

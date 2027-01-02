import {useEffect} from 'react';

import {useLatest} from './hooks';

interface Layer {
  close: () => void;
}

/** What's open over the page that Back closes before it goes anywhere, in the order it opened. */
const layers: Layer[] = [];

/** Has the browser's Back close this while it's open, as people expect of a sheet on a phone. */
export function useClosedByBack(open: boolean, close: () => void): void {
  const latest = useLatest(close);

  useEffect(() => {
    if (!open) return;
    const layer: Layer = {close: () => latest.current()};
    layers.push(layer);

    return () => {
      layers.splice(layers.indexOf(layer), 1);
    };
  }, [open, latest]);
}

/** Closes the layer in front. Answers whether there was one. */
export function closeFrontLayer(): boolean {
  const front = layers.at(-1);
  front?.close();

  return front !== undefined;
}

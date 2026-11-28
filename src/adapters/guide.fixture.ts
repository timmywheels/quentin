/**
 * A guide rendered for real, for the sinks' tests: the example run's Markdown in a store of
 * its own, its four screenshots copied beside it as the guide renderer copies them.
 */
import type { Output, Store } from "#contracts/plugins";
import { script, timeline } from "#formats/examples/add-customer";
import { guide } from "#renderers/guide";
import { tempStore } from "#core/temp.fixture";

/**
 * Renders the example's guide, each screenshot a few bytes of its own name.
 * @returns {Promise<{ output: Output; store: Store }>} The guide as an output, and its store.
 */
const renderedGuide = async (): Promise<{ output: Output; store: Store }> => {
  const store = await tempStore(),
    shots = Object.values(timeline.screens).map((screen) => screen.screenshot);
  await Promise.all(
    shots.map(async (shot) => {
      await store.put(shot.path, new TextEncoder().encode(shot.path));
    }),
  );
  return { output: { asset: await guide().render({ script, timeline }, "md", store), format: "md" }, store };
};

export { renderedGuide };

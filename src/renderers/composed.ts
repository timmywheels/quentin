/**
 * What the film renderers share: a build's composition, with a plain error when the build
 * hasn't made one yet.
 */
import type { Build } from "#contracts/plugins";
import type { Composition } from "#formats/composition";

/**
 * The build's composition.
 * @param {Build} build - The build.
 * @param {string} output - What is being rendered, for the error.
 * @returns {Composition} Its composition.
 */
const composed = (build: Build, output: string): Composition => {
  if (!build.composition) {
    throw new Error(`"${build.timeline.id}" has no composition yet: build it (the cut pass makes one) before rendering ${output}.`);
  }
  return build.composition;
};

export { composed };

// Names and files come from LOOKS in tools/make_character.py. `dot` is the fur color on the button.
import type { Look } from '../world/world'

export const models = {
  him: {
    label: 'Him', face: '/him.jpg', file: '/character.glb', furs: {
      brown: '#a67c55', orange: '#e0954f', gray: '#8f979c', black: '#3f3a3c', cream: '#e6c795', cocoa: '#6b4a3a',
    } as Record<string, string>,
  },
  her: {
    label: 'Her', face: '/her.jpg', file: '/character_girl.glb', furs: {
      calico: '#dc8f4c', tortie: '#b06a35', silver: '#b9c0c6', peach: '#f0b78a', tuxedo: '#3d3538', snow: '#fbf6ea',
    } as Record<string, string>,
  },
}
export const firstFur = (model: Look['model']) => Object.keys(models[model].furs)[0]!
export const textureOf = (model: Look['model'], fur: string) => models[model].file.replace('.glb', `_${fur}.png`)

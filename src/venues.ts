import { chapter, type Champion } from './tour'

export function venueFor(stage: number, legend: Champion) {
  const palettes = [
    ['#109f9f', '#086f88', '#146bce', '#1051b0', '#0c2c6c', '#dcff36'],
    ['#86b669', '#368476', '#308bbc', '#146797', '#124945', '#daff7b'],
    ['#ffcb84', '#cb845c', '#0eaebe', '#037597', '#005d75', '#fff190'],
    ['#154f71', '#19244e', '#615ac4', '#39399e', '#2a1856', '#ff88c6'],
    ['#20aeeb', '#017aac', '#1972d9', '#063fa1', '#062f69', '#c8ff38'],
    ['#402d76', '#140e44', '#076e9a', '#143277', '#170e36', '#ffbf42'],
    ['#4d9756', '#1a613c', '#62a345', '#388348', '#26164f', '#f1f8ed'],
    ['#ffab72', '#b95133', '#da683d', '#b64725', '#47182a', '#ffe581'],
    ['#3a87a1', '#103867', '#384cbe', '#223190', '#101347', '#ffdd75'],
  ]
  const [edge, shadow, far, near, wall, accent] = palettes[stage === 7 && legend === 'sterling' ? 8 : stage]
  const name = stage ? chapter(stage, legend).venue.toUpperCase() : 'SUNSET OPEN'
  return {
    stage,
    name,
    edge,
    shadow,
    far,
    near,
    wall,
    accent,
    night: stage === 3 || stage === 5 || (stage === 7 && legend === 'sterling'),
  }
}
export type Venue = ReturnType<typeof venueFor>

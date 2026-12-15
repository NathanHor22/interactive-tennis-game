/** Shared wire types. No Node dependencies, so clients can import this directly. */
export type Mode = 'practice' | 'singles' | 'doubles' | 'story'
export const SEATS: Record<Mode, number[]> = {
  story: [0],
  practice: [0],
  singles: [0, 2],
  doubles: [0, 2, 1, 3],
}
export type Player = {
  seat: number
  character: number
  ready: boolean
  connected: boolean
  local: boolean
}
export type Room = {
  code: string
  storyHero?: number
  mode: Mode
  locked: boolean
  hostOnline: boolean
  players: Player[]
}
export type Cue = {
  type: 'cue'
  seat: number // -1 broadcasts
  text: string
  turn?: number
  vibrate?: number // milliseconds
}
/** at is measured in server-epoch ms (see ping / pong). seq increases per connection. */
export type Swing = { type: 'swing'; at: number; seq: number; power: number; turn?: number }
/** Player-relative axes in [-1,1], movement intensity in [0,1]. No raw device angles leave the phone. */
export type RacketPose = { sweep: number; lift: number; twist: number; power: number }
export type PosePacket = { type: 'pose'; at: number; seq: number; pose: RacketPose | null }
/** The display offers a data channel to a single ready phone. The id belongs to that offer. */
export type Signal = {
  type: 'signal'
  seat: number
  id: string
  sdp?: string
  candidate?: RTCIceCandidateInit
}
export type ClientMessage =
  | { type: 'create'; mode: Mode }
  | { type: 'join'; code: string }
  | { type: 'resume'; code: string; token: string }
  | { type: 'ping'; t: number }
  | { type: 'leave' }
  | Signal
  // Host
  | { type: 'mode'; mode: Mode }
  | { type: 'local'; character: number | null } // add/change a ready keyboard player in seat 0 or remove with null
  | { type: 'lock'; locked: boolean; storyHero?: number }
  | { type: 'kick'; seat: number }
  | Cue
  // Controller
  | { type: 'pick'; character?: number; seat?: number }
  | { type: 'ready'; ready: boolean }
  | Swing
  | PosePacket
export type ServerMessage =
  | { type: 'welcome'; token: string; seat: number | null; room: Room; joinOrigin: string; direct?: boolean }
  | { type: 'room'; room: Room; seat: number | null } // null = display, even with keyboard enabled
  | { type: 'pong'; t: number; now: number }
  | { type: 'error'; message: string }
  | { type: 'ended'; message: string }
  | (Swing & { seat: number })
  | (PosePacket & { seat: number })
  | Signal
  | Cue

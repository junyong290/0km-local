export type Vec3 = [number, number, number]
export interface Member {
  id: string
  email: string
  nickname: string
  role?: string
  canAdmin?: boolean
  shareState?: boolean
  shareFollows?: boolean
  avatar?: string
  followerCount?: number
  followingCount?: number
  bio?: string
}
export interface Space {
  id: string
  slug: string
  name: string
  cityId: string
  citySlug: string
  primaryLandmarkId: string
  roomId: string
  capacity: number
  occupancy: number
  ready: boolean
  assetVersion: string
  averageRating?: number
  reviewCount?: number
}
export interface Membership {
  slug?: string
  jump?: number
  jumpStart?: number
  run?: boolean
  yaw?: number | null
  outfit?: string | null
  studyState?: string | null
  id: string
  movementVersion?: number
  seq?: number
  roomId: string
  userId: string
  tabId?: string
  controllerVersion: number
  version: number
  seatId: string | null
  position: Vec3
  assetVersion: string
  nickname?: string
}
export interface Focus {
  id: string
  state: 'FOCUS' | 'PAUSED' | 'ENDED'
  version: number
  startedAt: string
  focusedSeconds: number
  targetMinutes: number
  goalReachedAt?: string | null
  endReason?: string | null
  planId?: string | null
}
export interface Seat {
  seatId: string
  seatPoseType?: "CHAIR" | "TOILET_SEATED" | "SQUAT"
  poseRoot?: Vec3
  sit: Vec3
  interact: Vec3
  camera: Vec3
  look: Vec3
  exit: Vec3
  yaw: number
  doorNode?: string
  deskNode?: string
  doorOpenY?: number
  doorClosedY?: number
  deskFoldedX?: number
  deskDeployedX?: number
  approachPath: Vec3[]
}
export interface Bounds {
  minX: number
  maxX: number
  minZ: number
  maxZ: number
}
export interface Layout {
  slug: string
  assetVersion: string
  layoutVersion: string
  spawn: Vec3
  walkBounds: Bounds
  colliders: Bounds[]
  fixtureBounds?: Bounds[]
  seats: Seat[]
}
export interface DesignSpace {
  slug: string
  name: string
  en: string
  city: string
  area: string
  landmark: string
  type: string
  blurb: string
  country: string
  color: string
}
export interface Landmark {
  citySlug?: string
  slug?: string
  id: string
  name: string
  cityId: string
  latitude?: number
  longitude?: number
  sourceUrl?: string
  description?: string
}
export interface Snapshot {
  members: Membership[]
  self: Membership
  roomVersion: number
}
export interface Chat {
  system?: boolean
  id?: string
  messageId?: string
  clientMessageId?: string
  text: string
  nickname?: string
  userId?: string
  createdAt?: string
}

import type { Outfit } from './wardrobe'

export type MemberId = number | string
export type Guest = {
  speaker?:string
  id: MemberId
  name: string
  outfit?: Outfit | null
  seat?: string
  host: boolean
  ready: boolean
  online?: boolean
  status?: string
}
export type LoungeMessage = {
  id: MemberId
  author?: MemberId | null
  name?: string
  text: string
  system?: boolean
  at?: number | string
}
export type LoungeProps = {
  flight?:string
  mode: 'flight' | 'game'
  kind?: 'flight' | 'cafe'
  title: string
  capacity: number
  people: readonly Guest[]
  me: MemberId
  messages: readonly LoungeMessage[]
  busy?: boolean
  notice?: string
  countdown?: number | null
  background?: string
  limit?: number
}

export function viewOf(props: LoungeProps) {
  const gate = props.mode === 'flight'
  const cabin = !gate && props.kind === 'flight'
  return {
    gate, cabin,
    backdrop: gate ? (window.innerWidth*window.devicePixelRatio<=1248?'/media/apron-1248.webp':'/media/apron-2172.webp') : cabin ? '/media/cabin-sky.jpg'
      : props.background || '/art/atlas/hangang-sunset.webp'
  }
}

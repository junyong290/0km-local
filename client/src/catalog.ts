import type { DesignSpace } from './types'
// Editorial descriptions of the original virtual interiors. Membership and source records arrive from the API.
export const concepts: DesignSpace[] = [
  {
    slug: 'hangang-sunset',
    name: '한강 노을 카페',
    en: 'Hangang Sunset',
    city: '서울',
    country: '대한민국',
    area: '여의도',
    landmark: '여의도한강공원',
    type: '전망 카페',
    blurb: '긴 창가석에 앉아, 한강의 저녁빛과 함께 공부하세요.',
    color: '#9e633e',
  },
  {
    slug: 'gwangalli-ocean',
    name: '광안리 오션 카페',
    en: 'Gwangalli Ocean',
    city: '부산',
    country: '대한민국',
    area: '광안리',
    landmark: '광안리해수욕장',
    type: '전망 카페',
    blurb: '바다를 향한 창과 푸른빛이 차분한 공부 시간을 만듭니다.',
    color: '#698e94',
  },
  {
    slug: 'eiffel-atelier',
    name: '에펠 아틀리에',
    en: 'Eiffel Atelier',
    city: '파리',
    country: '프랑스',
    area: '에펠탑',
    landmark: '에펠탑',
    type: '전망 카페',
    blurb: '파리의 지붕과 에펠탑을 마주한 작은 아틀리에입니다.',
    color: '#a98260',
  },
  {
    slug: 'louvre-secret-study',
    name: '루브르 비밀 공부방',
    en: 'Louvre Secret Study',
    city: '파리',
    country: '프랑스',
    area: '루브르',
    landmark: '루브르 박물관',
    type: '개인 칸',
    blurb: '대리석 복도 너머, 작은 책상이 펼쳐지는 나만의 공부 칸을 만나세요.',
    color: '#82796d',
  },
]
export const cover = (slug: string) =>
  slug === 'hangang-sunset' ? '/art/hangang-cover.png' : '/art/atlas/' + slug + '.webp'
export const thumbnail=(slug:string)=>'/art/atlas/'+slug+'-sm.webp'
export const sources=(slug:string)=>slug==='hangang-sunset'?undefined:
  thumbnail(slug)+' 880w, '+cover(slug)+' 2400w'

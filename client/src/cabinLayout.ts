// Bookings keep the same physical rows across visual asset revisions.
export const premiumVersion = '6.0.0'
export const premiumAsset = 'aircraft-cabin-studio'
export const standardRows = Array.from({ length: 12 }, (_, i) =>
  Array.from('ABCDEF', (c) => String(i + 1).padStart(2, '0') + c),
)
export const premiumRows = [
  ['01A', '01F'],
  ['01B', '01E'],
  ['01C', '01D'],
  ['02A', '02B', '02E', '02F'],
  ['02C', '02D', '03B', '03E'],
  ['03A', '03C', '03D', '03F'],
  ...standardRows.slice(3),
]
export function describeSeat(id: string, premium = true) {
  const row = (premium ? premiumRows : standardRows).find((ids) => ids.includes(id)) ?? []
  const i = row.indexOf(id)
  return {
    name: row.length === 2 ? '퍼스트' : row.length === 4 ? '비즈니스' : '이코노미',
    position:
      i === 0 || i === row.length - 1
        ? '창가'
        : i === row.length / 2 || i === row.length / 2 - 1
          ? '통로'
          : '가운데',
    detail:
      row.length === 2
        ? '독립 스위트 · 우드 콘솔'
        : row.length === 4
          ? '넓은 리클라이너 · 개인 콘솔'
          : '패브릭 좌석 · 접이식 테이블',
  }
}

export const cabins = [
  {id:'First', name:'퍼스트', line:'조용한 개인 공간'},
  {id:'Business', name:'비즈니스', line:'더 넓은 나만의 몰입'},
  {id:'Economy', name:'이코노미', line:'가볍게 떠나는 집중'},
] as const
export type CabinName = typeof cabins[number]['id']
export function classOf(id:string):CabinName | undefined {
  const row=premiumRows.find(ids=>ids.includes(id))
  return row ? cabins[row.length/2-1].id : undefined
}

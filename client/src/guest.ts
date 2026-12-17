// Set only on the invitation gateway's production HTML. Server checks are independent.
export const guestRoom=document.querySelector<HTMLMetaElement>('meta[name="study-room"]')?.content || ''
export const privateBeta=!!document.querySelector('meta[name="study-beta"]')
export const guestPath='/study-flights/'+guestRoom

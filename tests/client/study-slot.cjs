// ISO wall time for five-minute bookings. Callers supply the zone-adjusted time.
module.exports=ms=>new Date(Math.ceil(ms/300000)*300000).toISOString().slice(0,16)

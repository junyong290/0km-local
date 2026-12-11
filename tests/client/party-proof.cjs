const assert = require('node:assert/strict')

// Reusable for live capture and offline rechecking of either passenger's proof.json.
module.exports = (proof, passenger) => {
  assert.equal(proof.bells.length, 3)
  for (const [index, stage] of ['departure', 'cruise', 'landing'].entries()) {
    const bell = proof.bells[index]
    const film = proof.films.find(f => f.src.includes(stage))
    assert(film && bell.src.includes(stage))
    assert(bell.endedAfter >= bell.duration - .06 && bell.rate === 1 && !bell.loop)
    assert(Math.abs(bell.gain - .45 * (passenger ? .35 : .5)) < .002)
    if (stage === 'cruise') assert(bell.mediaTime >= .98 && bell.mediaTime < 1.4)
    else assert(Math.abs(bell.at - film.at) < 500)
  }
  assert(proof.films.filter(f => f.src.includes('cruise')).length >= 2)
  assert(proof.finished.some(f => f.src.includes('cruise')))
}

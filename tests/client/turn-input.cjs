// Playwright's round trip can outlast a quarter turn when recording. Schedule
// the release on a rendered frame. The app still receives the normal key events.
// Never write to the actor, camera or clock. Also release Playwright's key state.
module.exports = async function turn(page, key, sample, radians = Math.PI / 2 - 0.03) {
  const sign = key === 'ArrowRight' ? -1 : 1;
  await page.evaluate(
    ({ key, sample, sign, radians }) => {
      const yaw = () => (sample === 'trace' ? window.t.y : window.latest.facing);
      let previous = yaw(),
        total = 0;
      window.turnReleased = false;
      function frame() {
        const delta = yaw() - previous;
        previous = yaw();
        total += sign * Math.atan2(Math.sin(delta), Math.cos(delta));
        if (total < radians) {
          requestAnimationFrame(frame);
          return;
        }
        document.body.dispatchEvent(
          new KeyboardEvent('keyup', { key, code: key === 'a' ? 'KeyA' : key, bubbles: true }),
        );
        window.turnReleased = true;
      }
      requestAnimationFrame(frame);
    },
    { key, sample, sign, radians },
  );
  await page.keyboard.down(key);
  try {
    await page.waitForFunction(() => window.turnReleased);
  } finally {
    await page.keyboard.up(key);
  }
};

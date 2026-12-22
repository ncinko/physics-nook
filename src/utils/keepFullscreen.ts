/**
 * Runs something that makes the browser leave fullscreen, such as its device
 * list, and goes back afterwards.
 *
 * A page cannot stop the browser from leaving. Until it may go back, the
 * simulation fills the window instead, as SimulationBlock does where fullscreen
 * is not available.
 */
const FILLS_WINDOW = 'is-fallback-fullscreen';

export const keepFullscreen = async <T>(work: () => Promise<T>): Promise<T> => {
  const block = typeof document === 'undefined' ? null : document.fullscreenElement;
  if (!block?.matches('[data-simulation-block]')) return work();

  // Before SimulationBlock's own listener, which then keeps the block as it is.
  const onLeave = () => {
    if (!document.fullscreenElement) block.classList.add(FILLS_WINDOW);
  };
  window.addEventListener('fullscreenchange', onLeave, { capture: true });
  try {
    return await work();
  } finally {
    window.removeEventListener('fullscreenchange', onLeave, { capture: true });
    void goBack(block);
  }
};

const goBack = async (block: Element): Promise<void> => {
  if (!block.classList.contains(FILLS_WINDOW)) return;
  try {
    await block.requestFullscreen();
  } catch {
    // Only a recent click allows it, so the next one does.
    block.addEventListener(
      'click',
      (event) => {
        const isToggle = event.target instanceof Element && event.target.closest('[data-simulation-fullscreen-toggle]');
        if (!isToggle && block.classList.contains(FILLS_WINDOW)) void block.requestFullscreen().catch(() => {});
      },
      { capture: true, once: true },
    );
  }
};

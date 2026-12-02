// An unconfirmed clean preview can be withdrawn as a group. Once the user
// interacts with its document, leave it in their hands even if the source stays.
export function keepTransferReceipt(document: EventTarget, withdraw: () => boolean) {
  const input = ['pointerdown', 'keydown', 'beforeinput', 'wheel'] as const;
  let touched = false;
  const touch = () => { touched = true; };
  for (const event of input) document.addEventListener(event, touch, true);
  return (keep: boolean) => {
    for (const event of input) document.removeEventListener(event, touch, true);
    if (!keep && !touched) withdraw();
  };
}

// For a button after which something else lies under the finger: a quick second tap would hit that. So for half a second
// nothing on the page can be tapped.
export function tapOnce(run) {
  const { classList } = document.documentElement
  if (classList.contains('tapped')) return
  classList.add('tapped')
  setTimeout(() => classList.remove('tapped'), 500)
  run()
}

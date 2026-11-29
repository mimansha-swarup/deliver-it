import { useEffect } from 'react'
import { useBorrow } from '../game/borrow'

/*
 * A line about the vehicle the rider has waved down (game/borrow.ts), under the arrow at the top:
 * "Waving down the car… walk to it" while it pulls up and waits, and a few seconds of why when it's
 * given up on. A wave used to say nothing, and the car that pulled up a little way on looked like
 * any other.
 */
export function BorrowNote() {
  const note = useBorrow((state) => state.note)
  const noteFor = useBorrow((state) => state.noteFor)
  useEffect(() => {
    if (note === null || noteFor === null) return
    const timer = window.setTimeout(() => {
      if (useBorrow.getState().note === note) useBorrow.setState({ note: null, noteFor: null })
    }, noteFor * 1000)
    return () => window.clearTimeout(timer)
  }, [note, noteFor])
  if (!note) return null
  return (
    <p className="park-hint borrow-note" role="status">
      {note}
    </p>
  )
}

// Which address the Ride screen is showing. Before a ride it follows the window's; from the start of a
// ride it stays on the one the ride began at, so neither leaving for another screen nor a link back
// with another workout in it loads the screen afresh over the ride.

export interface Place {
  pathname: string;
  /** New on every navigation, also to the same address. */
  key: string;
}

export class HeldPlace<P extends Place> {
  private held: P | null = null;
  private seen: string | null = null;

  /** The address to show the Ride screen at, or null when it isn't up. */
  at(now: P, riding: boolean): P | null {
    const here = now.pathname === "/ride";
    if (riding) {
      this.held ??= now;
    } else if (!here) {
      this.held = null;
    } else if (now.key !== this.seen || !this.held) {
      // Only a new navigation moves it: a ride just saved stays up with its survey.
      this.held = now;
    }
    this.seen = now.key;
    return this.held;
  }
}

#pragma once
#include <cmath>

namespace belka {
// Keep the same phase even when a frame crosses its nominal tick.
inline double frameBudget(unsigned fps) {
    const double fraction = fps ? 125.0 / fps : 0.0; // one eighth of a period
    return fraction < 16.0 ? fraction : 16.0;
}

// A zero-buffer publisher may continue reading a packet already in progress.
// No timer is armed. As soon as stdin goes dry it must publish normally.
inline bool canFinishFrame(double tick, double now, unsigned bufferMs, unsigned fps) {
    return !bufferMs && now >= tick && now < tick + frameBudget(fps);
}

// Publishing the previous frame a few milliseconds before a buffered frame
// matures can lose that frame altogether on the following tick. Only wait for
// data already in the queue. The caller keeps the original periodic clock.
inline double bufferedDeadline(double tick, double oldestArrival, unsigned bufferMs, unsigned fps) {
    if (!bufferMs || !fps) return tick;
    double ready = oldestArrival + bufferMs;
    // Queue::select subtracts the delay. Avoid rounding that cutoff just
    // below the frame timestamp when the two sums have different exponents.
    if (ready - bufferMs < oldestArrival) ready = std::nextafter(ready, ready + 1.0);
    // A buffered frame has already been decoded. Allow up to two input
    // budgets for its minimum age, capped at 32 ms and a quarter period.
    // The zero-buffer reader keeps the shorter cap and never waits on input.
    return ready > tick && ready <= tick + 2.0 * frameBudget(fps) ? ready : tick;
}
}

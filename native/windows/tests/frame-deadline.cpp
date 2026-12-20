// Offline regression. Build with a C++17 compiler. No device, system clock or OS API.
#include "../frame-deadline.hpp"
#include <array>
#include <cmath>
#include <iostream>
#include <cstdlib>

namespace {
void requireAt(bool ok, int line) {
    if (!ok) {
        std::cerr << "unexpected publication time at line " << line << '\n';
        std::exit(1);
    }
}
#define check(ok) requireAt((ok), __LINE__)
void replay(unsigned fps, unsigned delay) {
    // The oldest candidate crosses its minimum age just after every second
    // tick. Selecting immediately would repeat, then discard it at the next tick.
    constexpr std::array<double, 8> offsets{{-7, 1.4, -9, 2.4, -4, 1.0, -7, 0.5}};
    const double period = 1000.0 / fps;
    int oldRepeats = 0;
    double previous = 0;
    for (int i = 0; i < 80; ++i) {
        const double tick = 1000 + i * period;
        const double arrival = tick - delay + offsets[i % offsets.size()];
        if (arrival > tick - delay) ++oldRepeats;
        const double publish = belka::bufferedDeadline(tick, arrival, delay, fps);
        check(publish >= tick && publish <= tick + 2.41);
        check(arrival <= publish - delay);
        check(i == 0 || std::abs(publish - previous - period) < 2.41);
        previous = publish;
    }
    check(oldRepeats == 40);
}

void lateBufferedFrame(unsigned fps, unsigned delay) {
    // Two consecutive input frames straddle a publication tick. Missing the
    // first by 18 ms causes a repeat and both become eligible next time.
    // The bounded wait applies only to a frame we already have.
    const double period = 1000.0 / fps;
    const double tick = 1100.0;
    const double first = tick - delay + 18.0;
    const double second = tick + period - delay - 1.0;
    const double wake = belka::bufferedDeadline(tick, first, delay, fps);
    check(wake == tick + 18.0);
    check(first <= wake - delay && second > wake - delay);
    check(second <= tick + period - delay);
    check(belka::bufferedDeadline(tick + period, second, delay, fps) == tick + period);
    check(belka::bufferedDeadline(tick, first, 0, fps) == tick);
    check(!belka::canFinishFrame(tick, tick + 18.0, 0, fps));
}
}

int main() {
    check(!belka::canFinishFrame(0, 0, 0, 0));
    for (unsigned fps : {4u, 6u, 8u}) {
        replay(fps, 100);
        replay(fps, 200);
        lateBufferedFrame(fps, 100);
        lateBufferedFrame(fps, 200);
    }
    for (unsigned fps = 1; fps <= 30; ++fps) {
        const double tick = 5000.0;
        const double limit = tick + (fps < 8 ? 16.0 : 125.0 / fps);
        check(!belka::canFinishFrame(tick, tick - 0.1, 0, fps));
        check(belka::canFinishFrame(tick, tick, 0, fps));
        check(belka::canFinishFrame(tick, std::nextafter(limit, tick), 0, fps));
        check(!belka::canFinishFrame(tick, limit, 0, fps));
        check(!belka::canFinishFrame(tick, tick, 100, fps));
        check(!belka::canFinishFrame(tick, tick, 200, fps));
        for (int n = -400; n <= 400; ++n) {
            const double shift = n / 10.0;
            check(belka::bufferedDeadline(tick, tick + shift, 0, fps) == tick);
            for (unsigned delay : {100u, 200u}) {
                const double target = belka::bufferedDeadline(tick, tick - delay + shift, delay, fps);
                check(target >= tick && target <= tick + 32 && target <= tick + 250.0 / fps);
                if (shift <= 0 || shift > 32 || shift > 250.0 / fps) check(target == tick);
                else check(std::abs(target - tick - shift) < 1e-9);
                if (shift <= 16 && shift <= 125.0 / fps)
                    check(target <= tick + 16 && target <= tick + 125.0 / fps);
            }
        }
    }
    std::cout << "frame deadline tests passed\n";
}

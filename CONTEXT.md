# FitCast

FitCast turns a cycling ride's recorded data into overlay video and into live ANT+ sensor data that external tools can receive.

## Language

**Broadcasting**:
Idle ANT+ transmission of zero-valued sensors so a receiver can discover and pair, before any ride data is replayed.
_Avoid_: Advertising, pairing mode

**Playback**:
Replaying the selected time range of a ride over an already-open broadcast, at 1x–10x ride-time speed.
_Avoid_: Streaming, simulation

**Hardware path**:
Transmission through the real ANT+ dongle, as opposed to the simulation fallback.
_Avoid_: Real mode, live mode

**Simulation fallback**:
The state where the app logs correct-looking payloads without transmitting, entered when the dongle cannot be opened or a write fails.
_Avoid_: Dry run, mock mode

**Receiver**:
Any ANT+ consumer of the broadcast, such as Xert EBC, Zwift or a head unit.
_Avoid_: Client, listener

**Validated broadcast**:
A broadcast that has passed the full on-demand integration run on the hardware path against Xert EBC plus one independent receiver, on all three channels (power, heart rate, cadence), with no near-miss left unresolved or unwaived.
_Avoid_: Working, verified

**Near-miss**:
A run whose displayed values are correct but which breaks a pass criterion (a recovered dropout, lag past tolerance, a receiver-specific oddity). Logged, and blocks validation until resolved or explicitly waived.
_Avoid_: Flaky, partial pass

**Hardware integration test**:
A test that needs the physical dongle and a receiver, run only on demand and never in CI.
_Avoid_: E2E test, CI test

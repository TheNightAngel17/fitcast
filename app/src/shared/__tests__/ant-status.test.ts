import { describe, expect, it } from 'vitest';
import { describeAntMode } from '../ant-status';

describe('describeAntMode', () => {
  it('reads as not broadcasting with no status or when idle', () => {
    expect(describeAntMode(null).tone).toBe('none');
    expect(describeAntMode({ status: 'idle', simulated: true }).tone).toBe('none');
  });

  it('reports hardware only when not simulated', () => {
    const d = describeAntMode({ status: 'playing', simulated: false });
    expect(d.tone).toBe('hardware');
    expect(d.label).toBe('Hardware');
  });

  it('flags simulation loudly and includes the fallback reason', () => {
    const d = describeAntMode({ status: 'broadcasting', simulated: true, fallbackReason: 'dongle did not open' });
    expect(d.tone).toBe('simulated');
    expect(d.label).toBe('SIMULATED');
    expect(d.detail).toContain('dongle did not open');
  });

  it('prefers the write error for a mid-run unplug', () => {
    const d = describeAntMode({
      status: 'playing',
      simulated: true,
      fallbackReason: 'hardware write failed',
      lastWriteError: 'LIBUSB_ERROR_NO_DEVICE',
    });
    expect(d.detail).toContain('LIBUSB_ERROR_NO_DEVICE');
  });

  it('still says simulated when no reason is known', () => {
    const d = describeAntMode({ status: 'broadcasting', simulated: true });
    expect(d.tone).toBe('simulated');
    expect(d.detail).not.toContain('Reason');
  });
});

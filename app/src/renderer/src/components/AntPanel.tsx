import React, { useCallback, useEffect, useState } from 'react';
import { formatDuration } from '../../../shared/ride-data';
import type { RangeSelection } from '../../../shared/timeline';
import { PLAYBACK_SPEEDS } from '../../../shared/playback-clock';
import {
  DEFAULT_ANT_DEVICE_IDS,
  validateAntDeviceIds,
  parseDeviceIdInput,
} from '../../../shared/settings-validation';
import type { AntDeviceIds } from '../../../shared/settings-validation';

const DEVICE_ID_FIELDS: ReadonlyArray<{ key: keyof AntDeviceIds; label: string }> = [
  { key: 'power', label: 'Power' },
  { key: 'heartRate', label: 'Heart rate' },
  { key: 'cadence', label: 'Cadence' },
];

export type AntState = 'idle' | 'broadcasting' | 'playing';

/** Live broadcaster telemetry, polled by App so the timeline can share it. */
export interface AntStatusSnapshot {
  status: string;
  elapsedSeconds: number;
  error?: string;
  lastPower: number;
  lastCadence: number;
  lastHeartRate: number;
}

interface Props {
  selection: RangeSelection;
  antState: AntState;
  setAntState: (state: AntState) => void;
  antStatus: AntStatusSnapshot | null;
  setStatus: (status: { message: string; type: 'info' | 'success' | 'warning' | 'error' }) => void;
}

export function AntPanel({
  selection,
  antState,
  setAntState,
  antStatus,
  setStatus,
}: Props): React.ReactElement {
  // Device IDs are edited as text so a half-typed value doesn't fight the user;
  // only a fully valid set is persisted, and an invalid one blocks broadcasting.
  const [idText, setIdText] = useState<Record<keyof AntDeviceIds, string>>({
    power: String(DEFAULT_ANT_DEVICE_IDS.power),
    heartRate: String(DEFAULT_ANT_DEVICE_IDS.heartRate),
    cadence: String(DEFAULT_ANT_DEVICE_IDS.cadence),
  });
  const parsedIds = {
    power: parseDeviceIdInput(idText.power),
    heartRate: parseDeviceIdInput(idText.heartRate),
    cadence: parseDeviceIdInput(idText.cadence),
  };
  const idError = validateAntDeviceIds(parsedIds);

  useEffect(() => {
    window.fitcast
      .getAntDeviceIds()
      .then((ids) =>
        setIdText({
          power: String(ids.power),
          heartRate: String(ids.heartRate),
          cadence: String(ids.cadence),
        })
      )
      .catch(() => undefined);
  }, []);

  const handleIdChange = useCallback(
    (key: keyof AntDeviceIds, value: string) => {
      const next = { ...idText, [key]: value };
      setIdText(next);
      const ids = {
        power: parseDeviceIdInput(next.power),
        heartRate: parseDeviceIdInput(next.heartRate),
        cadence: parseDeviceIdInput(next.cadence),
      };
      if (validateAntDeviceIds(ids) === null) {
        window.fitcast.setAntDeviceIds(ids).catch(() => undefined);
      }
    },
    [idText]
  );

  const handleStartBroadcast = useCallback(async () => {
    if (idError) {
      setStatus({ message: idError, type: 'error' });
      return;
    }
    try {
      await window.fitcast.startBroadcast();
      setAntState('broadcasting');
      setStatus({ message: 'Broadcasting idle ANT+ data — pair your devices now', type: 'success' });
    } catch (err) {
      setStatus({
        message: err instanceof Error ? err.message : 'Failed to start broadcast',
        type: 'error',
      });
    }
  }, [idError, setAntState, setStatus]);

  const handleStopBroadcast = useCallback(async () => {
    try {
      await window.fitcast.stopBroadcast();
      setAntState('idle');
      setStatus({ message: 'Broadcast stopped', type: 'info' });
    } catch (err) {
      setStatus({
        message: err instanceof Error ? err.message : 'Failed to stop broadcast',
        type: 'error',
      });
    }
  }, [setAntState, setStatus]);

  const [speed, setSpeed] = useState<number>(1);

  const handleStartPlayback = useCallback(async () => {
    try {
      await window.fitcast.startPlayback({
        startOffset: Math.round(selection.start),
        endOffset: Math.round(selection.end),
        speed,
      });
      setAntState('playing');
      setStatus({ message: 'Playback started — ride data broadcasting', type: 'success' });
    } catch (err) {
      setStatus({
        message: err instanceof Error ? err.message : 'Failed to start playback',
        type: 'error',
      });
    }
  }, [selection.start, selection.end, speed, setAntState, setStatus]);

  const handleStopPlayback = useCallback(async () => {
    try {
      await window.fitcast.stopPlayback();
      setAntState('broadcasting');
      setStatus({ message: 'Playback stopped — still broadcasting idle', type: 'info' });
    } catch (err) {
      setStatus({
        message: err instanceof Error ? err.message : 'Failed to stop playback',
        type: 'error',
      });
    }
  }, [setAntState, setStatus]);

  const live = antStatus ?? { lastPower: 0, lastCadence: 0, lastHeartRate: 0, elapsedSeconds: 0 };

  return (
    <div className="card">
      <h2>📡 ANT+ Broadcast</h2>

      <div style={{ fontSize: 12, color: 'var(--text-secondary)', marginBottom: 12 }}>
        Mode: <strong>Simulated</strong> (no USB dongle required)
      </div>

      {(antState === 'broadcasting' || antState === 'playing') && (
        <div className="live-readout">
          <div className="readout-item">
            <span className="readout-value">{live.lastPower}</span>
            <span className="readout-unit">watts</span>
          </div>
          <div className="readout-item">
            <span className="readout-value">{live.lastCadence}</span>
            <span className="readout-unit">rpm</span>
          </div>
          <div className="readout-item">
            <span className="readout-value">{live.lastHeartRate}</span>
            <span className="readout-unit">bpm</span>
          </div>
          {antState === 'playing' && (
            <div className="readout-item">
              <span className="readout-value">{formatDuration(live.elapsedSeconds)}</span>
              <span className="readout-unit">elapsed</span>
            </div>
          )}
        </div>
      )}

      <div className="form-group">
        <label>Device IDs</label>
        <div style={{ display: 'flex', gap: '8px' }}>
          {DEVICE_ID_FIELDS.map(({ key, label }) => (
            <div key={key} style={{ flex: 1 }}>
              <small>{label}</small>
              <input
                type="text"
                inputMode="numeric"
                value={idText[key]}
                disabled={antState !== 'idle'}
                onChange={(e) => handleIdChange(key, e.target.value)}
              />
            </div>
          ))}
        </div>
        {idError && <div className="form-error">{idError}</div>}
      </div>

      <div className="form-group">
        <label>Playback range (set on the timeline)</label>
        <div className="range-readout">
          {formatDuration(selection.start)} → {formatDuration(selection.end)} ·{' '}
          {formatDuration(selection.end - selection.start)}
        </div>
      </div>

      <div className="form-group">
        <label htmlFor="playback-speed">Playback speed</label>
        <select
          id="playback-speed"
          value={speed}
          disabled={antState === 'playing'}
          onChange={(e) => setSpeed(Number(e.target.value))}
        >
          {PLAYBACK_SPEEDS.map((s) => (
            <option key={s} value={s}>
              {s}×
            </option>
          ))}
        </select>
      </div>

      <div className="button-group">
        {antState === 'idle' && (
          <button className="btn-success" onClick={handleStartBroadcast} disabled={idError !== null}>
            Start Broadcasting
          </button>
        )}
        {antState === 'broadcasting' && (
          <>
            <button className="btn-primary" onClick={handleStartPlayback}>
              ▶ Playback
            </button>
            <button className="btn-danger" onClick={handleStopBroadcast}>
              Stop Broadcast
            </button>
          </>
        )}
        {antState === 'playing' && (
          <>
            <button className="btn-warning" onClick={handleStopPlayback}>
              ⏹ Stop Playback
            </button>
            <button className="btn-danger" onClick={handleStopBroadcast}>
              Stop All
            </button>
          </>
        )}
      </div>
    </div>
  );
}

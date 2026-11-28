import React, { useCallback, useEffect, useState } from 'react';
import { formatDuration } from '../../../shared/ride-data';
import type { RangeSelection } from '../../../shared/timeline';
import { PLAYBACK_SPEEDS } from '../../../shared/playback-clock';
import type { PlaybackSpeed } from '../../../shared/playback-clock';
import {
  DEFAULT_ANT_DEVICE_IDS,
  ID_FIELDS,
  idsToText,
  parseIdTexts,
  validateAntDeviceIds,
} from '../../../shared/settings-validation';
import { describeAntMode } from '../../../shared/ant-status';
import type { AntBroadcastState } from '../../../shared/ant-status';
import type { AntDeviceIds } from '../../../shared/settings-validation';

export type AntState = 'idle' | 'broadcasting' | 'playing';

/** Live broadcaster telemetry, polled by App so the timeline can share it. */
export type AntStatusSnapshot = AntBroadcastState;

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
  const [idText, setIdText] = useState(idsToText(DEFAULT_ANT_DEVICE_IDS));
  const idError = validateAntDeviceIds(parseIdTexts(idText));

  useEffect(() => {
    window.fitcast
      .getAntDeviceIds()
      .then((ids) => setIdText(idsToText(ids)))
      .catch(() => undefined);
  }, []);

  const handleIdChange = useCallback(
    (key: keyof AntDeviceIds, value: string) => {
      const next = { ...idText, [key]: value };
      setIdText(next);
      const ids = parseIdTexts(next);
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

  const [speed, setSpeed] = useState<PlaybackSpeed>(1);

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

  const mode = describeAntMode(antState === 'idle' ? null : antStatus);
  const live = antStatus ?? { lastPower: 0, lastCadence: 0, lastHeartRate: 0, elapsedSeconds: 0 };

  return (
    <div className="card">
      <h2>📡 ANT+ Broadcast</h2>

      <div
        role={mode.tone === 'simulated' ? 'alert' : 'status'}
        data-testid="ant-mode"
        style={{
          fontSize: 12,
          marginBottom: 12,
          padding: mode.tone === 'simulated' ? '8px 10px' : 0,
          borderRadius: 4,
          border: mode.tone === 'simulated' ? '1px solid var(--error)' : 'none',
          color:
            mode.tone === 'simulated'
              ? 'var(--error)'
              : mode.tone === 'hardware'
                ? 'var(--success)'
                : 'var(--text-secondary)',
        }}
      >
        Mode: <strong>{mode.label}</strong> - {mode.detail}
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
          {ID_FIELDS.map(({ key, label }) => (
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
          onChange={(e) => setSpeed(Number(e.target.value) as PlaybackSpeed)}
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

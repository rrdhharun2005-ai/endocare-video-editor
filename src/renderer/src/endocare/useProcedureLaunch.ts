/**
Subscribes to launch requests from the main process and starts the procedure.

Deliberately a separate hook with its own `ipcRenderer` subscription rather
than another entry in App.tsx's large IPC effect: that effect's dependency
array already lists over fifty callbacks, and adding to it risks resubscribing
the whole set.

There is no DOM test tooling in this project, so this hook is not covered by
tests. The logic worth testing was kept out of it: `decideLaunch` in
session.ts, and the API calls in api.ts.
*/

import { useCallback, useEffect, useRef, useState } from 'react';
import type { IpcRendererEvent } from 'electron';

import type { ProcedureLaunchRequest } from '../../../common/endocare/types.js';
import type { Procedure } from './api';
import { startProcedure } from './api';
import { decideLaunch } from './session';

const { ipcRenderer } = window.require('electron');

export interface ProcedureLaunchState {
  procedure: Procedure | undefined;
  /** Set while the backend is being asked to start the procedure. */
  starting: boolean;
  /** A launch that could not be completed, for display. */
  error: string | undefined;
  /** A refused patient switch, which the user must resolve. */
  blocked: string | undefined;
  clearError: () => void;
}

export default function useProcedureLaunch({ recording = false } = {}): ProcedureLaunchState {
  const [procedure, setProcedure] = useState<Procedure>();
  const [starting, setStarting] = useState(false);
  const [error, setError] = useState<string>();
  const [blocked, setBlocked] = useState<string>();

  // Read inside the IPC handler without resubscribing whenever they change --
  // a resubscribe between the click and the event would drop the launch.
  // Written in an effect, never during render.
  const procedureRef = useRef<Procedure | undefined>(undefined);
  const recordingRef = useRef(recording);

  useEffect(() => {
    procedureRef.current = procedure;
  }, [procedure]);

  useEffect(() => {
    recordingRef.current = recording;
  }, [recording]);

  const clearError = useCallback(() => {
    setError(undefined);
    setBlocked(undefined);
  }, []);

  useEffect(() => {
    let cancelled = false;

    async function onOpenProcedure(_event: IpcRendererEvent, request: ProcedureLaunchRequest) {
      const decision = decideLaunch(
        { current: procedureRef.current, recording: recordingRef.current },
        request,
      );

      if (decision.kind === 'alreadyOpen') return;

      if (decision.kind === 'confirmSwitch') {
        setBlocked(decision.message);
        return;
      }

      setBlocked(undefined);
      setError(undefined);
      setStarting(true);
      try {
        const started = await startProcedure(request);
        if (!cancelled) setProcedure(started);
      } catch (err) {
        if (!cancelled) {
          // The likeliest cause is the backend not running. Say so plainly:
          // nobody can read a log during a procedure.
          setError(err instanceof Error ? err.message : String(err));
        }
      } finally {
        if (!cancelled) setStarting(false);
      }
    }

    function onLaunchError(_event: IpcRendererEvent, message: string) {
      setError(message);
    }

    ipcRenderer.on('endocareOpenProcedure', onOpenProcedure);
    ipcRenderer.on('endocareLaunchError', onLaunchError);

    return () => {
      cancelled = true;
      ipcRenderer.off('endocareOpenProcedure', onOpenProcedure);
      ipcRenderer.off('endocareLaunchError', onLaunchError);
    };
  }, []);

  return { procedure, starting, error, blocked, clearError };
}

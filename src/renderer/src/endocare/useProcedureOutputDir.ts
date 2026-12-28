/**
Points the app's output directory at the open procedure's folder.

customOutDir is the one lever that decides where everything the editor writes
goes: captured stills, exported videos, extracted frames. Setting it when a
procedure opens is what makes "it files itself into the patient's folder"
true, rather than leaving the operator to pick a directory per case -- which
is exactly the step that gets skipped in a hurry, and the one that puts one
patient's images in another patient's folder.

The backend creates the directory before returning it, so there is nothing to
create here.

Only the transition to a new folder is applied. If the operator deliberately
changes the output directory afterwards, that choice stands until a different
procedure is opened.

There is no DOM test tooling in this project, so this hook is not covered by
tests; it holds no logic beyond the transition guard.
*/

import { useEffect, useRef } from 'react';

export default function useProcedureOutputDir({ storagePath, setCustomOutDir }: {
  storagePath: string | undefined,
  setCustomOutDir: (dir: string | undefined) => void,
}) {
  const appliedRef = useRef<string>(undefined);

  useEffect(() => {
    if (storagePath == null || storagePath === appliedRef.current) return;
    appliedRef.current = storagePath;
    setCustomOutDir(storagePath);
  }, [storagePath, setCustomOutDir]);
}

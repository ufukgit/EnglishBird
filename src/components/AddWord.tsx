// "+ Tekrara" düğmesi: kelime/ifadeyi kendi kelimelerine ekler (lib/mywords).
import { useEffect, useState } from 'react';
import { addToReview, inReview } from '../lib/mywords';

export default function AddWord({ en, tr, example }: { en: string; tr: string; example?: string }) {
  const [state, setState] = useState<'idle' | 'busy' | 'queued' | 'added' | 'exists'>('idle');
  useEffect(() => {
    void inReview(en).then((x) => x && setState('exists'));
  }, [en]);
  const done = state === 'queued' || state === 'added' || state === 'exists';
  return (
    <button
      className={`add-word${done ? ' done' : ''}`}
      disabled={done || state === 'busy'}
      aria-label={done ? 'Tekrarda' : `${en}: tekrara ekle`}
      onClick={async (e) => {
        e.stopPropagation();
        setState('busy');
        setState(await addToReview(en, tr, example));
      }}
    >
      {state === 'queued' ? '✓ Yeni kelimelere' : done ? '✓ Tekrarda' : '+ Tekrara'}
    </button>
  );
}

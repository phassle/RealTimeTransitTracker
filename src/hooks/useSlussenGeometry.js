import { useEffect } from 'react';
import { loadSlussenGeometry } from '../services/slussenGeometry';
import { useFetchState } from './useFetchState';

export function useSlussenGeometry() {
  const { data, error, run } = useFetchState();
  useEffect(() => {
    run(async () => {
      const blocks = await loadSlussenGeometry();
      return { data: blocks, error: blocks ? null : 'Slussen geometry unavailable' };
    });
  }, [run]);
  return { blocks: data, error };
}

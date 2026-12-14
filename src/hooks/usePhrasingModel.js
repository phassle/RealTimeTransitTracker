import { useState } from 'react';
import { downloadPhrasingModel } from '../services/localPhrasing';
import { useFetchState } from './useFetchState';

export function usePhrasingModel() {
  const [choice, setChoice] = useState(typeof fetch === 'function' ? 'off' : 'unavailable');
  const { data, loading, error, run } = useFetchState();
  function enable() {
    setChoice('enabled');
    if (!data && !loading) run(async () => ({ data: await downloadPhrasingModel() }));
  }
  return {
    status: choice !== 'enabled' ? choice : loading ? 'loading' : error ? 'failed' : data?.status,
    model: choice === 'enabled' ? data?.model : null,
    enable,
    disable: () => setChoice('off'),
    decline: () => setChoice('declined'),
  };
}

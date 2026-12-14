import { render } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { SlussenView } from './SlussenView';

afterEach(() => vi.unstubAllGlobals());

it('shares the pending municipal geometry request when switching back to 3D', () => {
  const network = vi.fn(() => new Promise(() => {}));
  vi.stubGlobal('fetch', network);
  const view = <SlussenView leaflet={{ current: null }} tilt={45} />;
  render(view).unmount();
  render(view).unmount();
  expect(network).toHaveBeenCalledTimes(1);
});

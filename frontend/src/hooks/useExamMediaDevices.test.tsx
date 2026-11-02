import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, expect, it, vi } from 'vitest'
import { useExamMediaDevices } from './useExamMediaDevices'

afterEach(() => vi.unstubAllGlobals())

it('renders default source state on the server without enumerating or requesting media permissions', () => {
  const enumerateDevices = vi.fn(), getUserMedia = vi.fn()
  vi.stubGlobal('navigator', { mediaDevices: { enumerateDevices, getUserMedia } })
  function View() { const devices = useExamMediaDevices(false, 'idle'); return <output>{devices.videoDeviceId || 'default camera'}</output> }
  expect(renderToStaticMarkup(<View />)).toContain('default camera')
  expect(enumerateDevices).not.toHaveBeenCalled(); expect(getUserMedia).not.toHaveBeenCalled()
})

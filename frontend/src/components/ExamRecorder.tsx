import { useEffect, useId, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react'
import type { ExamRecorderControls } from '../hooks/useExamRecorder'
import { useExamMediaDevices } from '../hooks/useExamMediaDevices'
import { createExamPlaybackOutputController, createExamRecordingObserver } from '../lib/examMediaDevices'
import { recordingTime } from '../lib/examRecorderPresentation'
import participant from '../assets/student-recording-placeholder.svg'
import './ExamRecorder.css'

export interface ExamRecorderProps {
  recorder: ExamRecorderControls
  disabled?: boolean
  description?: string
  onRecordingStart?: () => unknown
  onRecordingStop?: () => unknown
}

/** Native camera/recording preview. The owning hook supplies the same File to the upload consumer. */
export default function ExamRecorder({ recorder, disabled = false, description, onRecordingStart, onRecordingStop }: ExamRecorderProps) {
  const liveVideo = useRef<HTMLVideoElement>(null)
  const playbackVideo = useRef<HTMLVideoElement>(null)
  const [playbackError, setPlaybackError] = useState<string | null>(null)
  const { status, stream, take, elapsedMs, audioLevel, microphoneMuted, error } = recorder
  const recording = status === 'recording'
  const requesting = status === 'requesting'
  const stopping = status === 'stopping'
  const devicesLocked = disabled || requesting || recording || stopping || status === 'unsupported'
  const devices = useExamMediaDevices(devicesLocked, status)
  const deviceId = useId()
  const [output] = useState(createExamPlaybackOutputController)
  const outputError = useSyncExternalStore(output.subscribe, output.getSnapshot, output.getServerSnapshot)
  const [observer] = useState(createExamRecordingObserver)
  useLayoutEffect(() => { observer.setCallbacks({ onRecordingStart, onRecordingStop }) }, [observer, onRecordingStart, onRecordingStop])
  useEffect(() => { observer.update(status) }, [observer, status])
  useEffect(() => () => observer.dispose(), [observer])
  const level = recording ? Math.round(Math.max(0, Math.min(1, audioLevel)) * 100) : 0
  const sound = level > 2 && !microphoneMuted

  useEffect(() => {
    const video = liveVideo.current
    if (!video || !stream) return
    video.srcObject = stream
    void video.play().catch(() => { /* Muted preview may need the browser's play control. Capture remains independent. */ })
    return () => { video.pause(); video.srcObject = null }
  }, [stream])
  const previewUrl = take?.previewUrl
  useEffect(() => {
    const video = playbackVideo.current
    if (!video || !previewUrl) return
    output.setTarget(video)
    return () => { output.setTarget(null); video.pause(); video.removeAttribute('src'); video.load() }
  }, [output, previewUrl])
  useEffect(() => { output.select(devices.outputDeviceId) }, [output, devices.outputDeviceId])
  useEffect(() => () => output.dispose(), [output])

  const selection = { videoDeviceId: devices.videoDeviceId, audioDeviceId: devices.audioDeviceId }
  function start() { if (disabled) return; setPlaybackError(null); recorder.start(selection) }
  function reRecord() { if (disabled) return; setPlaybackError(null); recorder.reRecord(selection) }
  const canStart = !disabled && (status === 'idle' || status === 'error')
  return <section className="exam-recorder" aria-labelledby={deviceId + '-heading'} data-node-id="10:219">
    <header><span className="exam-recorder__pill">Video response</span><h2 id={deviceId + '-heading'} tabIndex={-1}>Record your response</h2>
      <p>{description ?? 'One video covers the whole exam. Speak clearly, then stop and review the sound and picture.'}</p></header>
    <fieldset className="exam-recorder__devices" disabled={devicesLocked}>
      <legend>Camera and microphone sources</legend>
      {devices.status !== 'unsupported' && <div className="exam-recorder__device-inputs">
        <label htmlFor={deviceId + '-camera'}>Camera<select id={deviceId + '-camera'} value={devices.videoDeviceId}
          onChange={(event) => devices.select('camera', event.target.value)}>
          <option value="">Default camera</option>{devices.cameras.map((option) => <option key={option.id} value={option.id}>{option.label}</option>)}
        </select></label>
        <label htmlFor={deviceId + '-microphone'}>Microphone<select id={deviceId + '-microphone'} value={devices.audioDeviceId}
          onChange={(event) => devices.select('microphone', event.target.value)}>
          <option value="">Default microphone</option>{devices.microphones.map((option) => <option key={option.id} value={option.id}>{option.label}</option>)}
        </select></label>
      </div>}
      <button type="button" disabled={devices.status === 'loading'} onClick={() => void devices.refresh()}>Refresh devices</button>
      <p>Choose sources for your next take. Device names may appear after permission is granted. Stop recording before changing devices; changing a selection keeps your current take.</p>
    </fieldset>
    {devices.message && <p className="exam-recorder__device-message" role="status">{devices.message}</p>}
    <div className="exam-recorder__layout">
      <div className="exam-recorder__video-shell" data-node-id="10:227">
        {stream ? <video ref={liveVideo} className="exam-recorder__video" autoPlay muted playsInline aria-label="Live camera preview" />
          : take ? <video key={take.previewUrl} ref={playbackVideo} className="exam-recorder__video" src={take.previewUrl} controls playsInline
            preload="metadata" aria-label="Recorded response preview" onPlay={() => { if (!output.canPlay()) playbackVideo.current?.pause() }}
            onError={() => setPlaybackError('This browser could not play the recording. Download it to check the video and audio, or re-record.')} />
          : <div className="exam-recorder__placeholder"><img src={participant} width="414" height="190" alt="Camera preview placeholder" />
            <p>{requesting ? 'Waiting for camera and microphone permission…' : 'Your camera preview appears when you record.'}</p></div>}
        <p className="exam-recorder__preview-note">{stream ? 'Live preview is muted to prevent feedback. Your microphone audio is being recorded.'
          : take ? 'Camera and microphone are off. Press play and turn up the volume to review your response.' : 'Camera and microphone are off.'}</p>
      </div>
      <div className="exam-recorder__controls">
        <div className={`exam-recorder__microphone${recording && !microphoneMuted ? ' exam-recorder__microphone--active' : ''}`} data-node-id="10:243">
          <h3>{recording ? microphoneMuted ? 'Microphone interrupted' : 'Microphone active' : take ? 'Microphone released' : 'Microphone check'}</h3>
          <p>{recording ? 'Speak and watch the live level move.' : requesting ? 'Allow access to both camera and microphone.' : 'The level responds to your voice while recording.'}</p>
          <div className="exam-recorder__meter" role="meter" aria-label="Microphone level" aria-valuemin={0} aria-valuemax={100}
            aria-valuenow={level} aria-valuetext={`${level}%${recording ? sound ? ' · sound detected' : ' · speak to test the microphone' : ' · microphone off'}`}>
            {Array.from({ length: 16 }, (_, index) => <span key={index} className={level > index * 100 / 16 ? 'is-active' : ''} />)}
          </div>
          <p className="exam-recorder__sound">{recording ? sound ? 'Sound detected' : microphoneMuted ? 'Microphone is muted or unavailable' : 'No sound detected yet — try speaking' : 'Not recording'}</p>
        </div>
        <div className="exam-recorder__timer" data-node-id="10:249"><span>Response timer</span>
          <output aria-label="Recording timer">{recordingTime(elapsedMs)}</output>
          <span className="exam-recorder__status" role="status">{recording ? '● Recording' : requesting ? 'Requesting permission' : stopping ? 'Preparing your preview…' : take ? 'Recording ready to review' : status === 'unsupported' ? 'Recording unavailable' : 'Ready when you are'}</span>
        </div>
        <div className="exam-recorder__buttons">
          <button type="button" className="exam-recorder__primary" disabled={!canStart} onClick={start}>Record</button>
          <button type="button" disabled={!recording} onClick={recorder.stop}>Stop</button>
          <button type="button" disabled={disabled || !take || status !== 'ready'} onClick={reRecord}>Re-record</button>
        </div>
        {(requesting || stopping) && <button type="button" className="exam-recorder__cancel" onClick={recorder.cancel}>Cancel recording</button>}
        {take && <><a className="exam-recorder__download" href={take.previewUrl} download={take.file.name}>Download recording</a>
          <button type="button" className="exam-recorder__cancel" disabled={disabled} onClick={() => { if (!disabled) recorder.discard() }}>Discard recording</button></>}
        {take && devices.supportsOutputSelection && devices.outputs.length > 0 && <label className="exam-recorder__speaker" htmlFor={deviceId + '-speaker'}>Playback speaker
          <select id={deviceId + '-speaker'} disabled={devicesLocked} value={devices.outputDeviceId} onChange={(event) => devices.select('output', event.target.value)}>
            <option value="">Default speaker</option>{devices.outputs.map((option) => <option key={option.id} value={option.id}>{option.label}</option>)}
          </select><span>Changing the speaker pauses playback. Press Play again after selecting it.</span>
        </label>}
        {take && (!devices.supportsOutputSelection || devices.outputs.length === 0) && <p className="exam-recorder__help">Speaker choices are not available in this browser. Use the native playback volume controls or your system audio output.</p>}
        <p className="exam-recorder__help">Re-recording discards the previous take immediately. Leaving this page or switching tabs releases the devices and clears the local recording.</p>
      </div>
    </div>
    {error && <p className="exam-recorder__error" role="alert">{error}</p>}
    {playbackError && take && <p className="exam-recorder__error" role="alert">{playbackError}</p>}
    {outputError && take && <p className="exam-recorder__error" role="alert">{outputError}</p>}
    {status === 'unsupported' && <p className="exam-recorder__error" role="alert">Browser recording is unavailable. Use a supported browser over HTTPS (or localhost) with camera and microphone access.</p>}
  </section>
}

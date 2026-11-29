import { useCallback, useEffect, useRef, useState } from 'react'
import { Capacitor, type PluginListenerHandle } from '@capacitor/core'
import { SpeechRecognition as NativeSpeech } from '@capacitor-community/speech-recognition'

/**
 * Reconocimiento de voz en 3 niveles (RF-05.1, RNF-03.2):
 *  1. Android nativo (@capacitor-community/speech-recognition), con permisos y
 *     resultados parciales en vivo.
 *  2. Web Speech API (Chrome/Edge/Safari), interimResults en vivo.
 *  3. Modo texto: sin soporte o sin permiso, el usuario escribe el comando.
 * Sólo se obtiene TEXTO: el audio nunca sale del dispositivo (RNF-04.3).
 */
export type SpeechMode = 'native' | 'web' | 'text'

/** Preferencia de idioma: español de Bolivia primero, luego genéricos. */
const PREFERRED_LANGS = ['es-BO', 'es-419', 'es-US', 'es-MX', 'es-ES', 'es']

/* Tipos mínimos de la Web Speech API (no están en lib.dom de TypeScript). */
interface WebSpeechAlternative {
  transcript: string
}
interface WebSpeechResult {
  isFinal: boolean
  0: WebSpeechAlternative
}
interface WebSpeechEvent {
  resultIndex: number
  results: ArrayLike<WebSpeechResult>
}
interface WebSpeechErrorEvent {
  error: string
}
interface WebSpeech {
  lang: string
  interimResults: boolean
  continuous: boolean
  maxAlternatives: number
  onresult: ((e: WebSpeechEvent) => void) | null
  onerror: ((e: WebSpeechErrorEvent) => void) | null
  onend: (() => void) | null
  start: () => void
  stop: () => void
  abort: () => void
}
type WebSpeechCtor = new () => WebSpeech

function webSpeechCtor(): WebSpeechCtor | null {
  const w = window as unknown as { SpeechRecognition?: WebSpeechCtor; webkitSpeechRecognition?: WebSpeechCtor }
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null
}

/** Modo disponible sin pedir permisos (para decidir la UI inicial). */
export function detectSpeechMode(): SpeechMode {
  if (Capacitor.isNativePlatform()) return 'native'
  return webSpeechCtor() ? 'web' : 'text'
}

const WEB_ERRORS: Record<string, { message: string; fallbackToText: boolean }> = {
  'not-allowed': { message: 'No hay permiso para usar el micrófono. Puedes escribir el comando.', fallbackToText: true },
  'service-not-allowed': { message: 'El navegador no permite el dictado. Puedes escribir el comando.', fallbackToText: true },
  'audio-capture': { message: 'No se detectó un micrófono. Puedes escribir el comando.', fallbackToText: true },
  network: { message: 'El dictado necesita internet. Puedes escribir el comando.', fallbackToText: true },
  'language-not-supported': { message: 'El dictado en español no está disponible aquí. Escribe el comando.', fallbackToText: true },
  'no-speech': { message: 'No te escuché. Toca el micrófono e inténtalo de nuevo.', fallbackToText: false },
}

interface Options {
  /** Se llama cuando el reconocimiento termina SOLO (silencio) con texto final. */
  onNaturalEnd?: (transcript: string) => void
}

export function useSpeechRecognition({ onNaturalEnd }: Options = {}) {
  const [mode, setMode] = useState<SpeechMode>(detectSpeechMode)
  const [listening, setListening] = useState(false)
  const [transcript, setTranscript] = useState('')
  const [notice, setNotice] = useState<string | null>(null)

  const webRef = useRef<WebSpeech | null>(null)
  const nativeHandles = useRef<PluginListenerHandle[]>([])
  const textRef = useRef('')
  /** true cuando el usuario canceló/detuvo: el fin no dispara onNaturalEnd. */
  const manualStop = useRef(false)
  const onEndRef = useRef(onNaturalEnd)
  useEffect(() => {
    onEndRef.current = onNaturalEnd
  }, [onNaturalEnd])

  const update = (t: string) => {
    textRef.current = t
    setTranscript(t)
  }

  const fallbackToText = useCallback((message: string) => {
    setMode('text')
    setListening(false)
    setNotice(message)
  }, [])

  const finish = useCallback(() => {
    setListening(false)
    const text = textRef.current.trim()
    if (!manualStop.current && text) onEndRef.current?.(text)
  }, [])

  const cleanupNative = useCallback(async () => {
    const handles = nativeHandles.current
    nativeHandles.current = []
    await Promise.all(handles.map((h) => h.remove().catch(() => undefined)))
  }, [])

  const startNative = useCallback(async () => {
    try {
      const { available } = await NativeSpeech.available()
      if (!available) return fallbackToText('El reconocimiento de voz no está disponible en este teléfono. Escribe el comando.')
      let perm = await NativeSpeech.checkPermissions()
      if (perm.speechRecognition !== 'granted') perm = await NativeSpeech.requestPermissions()
      if (perm.speechRecognition !== 'granted') {
        return fallbackToText('Sin permiso de micrófono. Actívalo en Ajustes del teléfono o escribe el comando.')
      }
      let language = 'es-ES'
      try {
        const { languages } = await NativeSpeech.getSupportedLanguages()
        const list = (languages as string[]).map(String)
        language = PREFERRED_LANGS.find((l) => list.includes(l)) ?? list.find((l) => l.startsWith('es')) ?? language
      } catch {
        /* algunos motores no listan idiomas: se usa es-ES */
      }
      await cleanupNative()
      nativeHandles.current.push(
        await NativeSpeech.addListener('partialResults', (d) => update(d.matches?.[0] ?? textRef.current)),
        await NativeSpeech.addListener('listeningState', (d) => {
          if (d.status === 'stopped') finish()
        }),
      )
      setListening(true)
      await NativeSpeech.start({ language, partialResults: true, popup: false, maxResults: 1 })
    } catch {
      fallbackToText('No se pudo iniciar el micrófono. Escribe el comando.')
    }
  }, [cleanupNative, fallbackToText, finish])

  const startWeb = useCallback(() => {
    const Ctor = webSpeechCtor()
    if (!Ctor) return fallbackToText('Tu navegador no permite dictar por voz. Escribe el comando.')
    const rec = new Ctor()
    rec.lang = 'es-BO'
    rec.interimResults = true
    rec.continuous = false
    rec.maxAlternatives = 1
    rec.onresult = (e) => {
      if (webRef.current !== rec) return // resultado tardío de una sesión ya abortada
      let text = ''
      for (let i = 0; i < e.results.length; i++) text += e.results[i]![0].transcript
      update(text)
    }
    rec.onerror = (e) => {
      const info = WEB_ERRORS[e.error]
      if (e.error === 'aborted' || webRef.current !== rec) return
      if (info?.fallbackToText) fallbackToText(info.message)
      else setNotice(info?.message ?? 'Hubo un problema con el dictado. Inténtalo de nuevo o escribe el comando.')
    }
    rec.onend = () => {
      // Un onend tardío de una sesión abortada no debe pisar la sesión nueva.
      if (webRef.current !== rec) return
      webRef.current = null
      finish()
    }
    webRef.current = rec
    setListening(true)
    try {
      rec.start()
    } catch {
      fallbackToText('No se pudo iniciar el dictado. Escribe el comando.')
    }
  }, [fallbackToText, finish])

  /**
   * Empieza a escuchar (limpia el texto previo). En modo texto no hace nada.
   * `forceMode` evita leer un `mode` desactualizado justo después de switchToVoice().
   */
  const start = useCallback(
    async (forceMode?: SpeechMode) => {
      const m = forceMode ?? mode
      manualStop.current = false
      setNotice(null)
      update('')
      if (m === 'native') await startNative()
      else if (m === 'web') startWeb()
    },
    [mode, startNative, startWeb],
  )

  /** Detiene la captura SIN disparar onNaturalEnd (Cancelar / Procesar ahora / cerrar). */
  const stop = useCallback(async () => {
    manualStop.current = true
    setListening(false)
    if (webRef.current) {
      webRef.current.abort()
      webRef.current = null
    }
    if (mode === 'native') {
      await NativeSpeech.stop().catch(() => undefined)
      await cleanupNative()
    }
  }, [mode, cleanupNative])

  /** Pasa a escribir el comando a mano (conserva lo dictado para editarlo). */
  const switchToText = useCallback(async () => {
    await stop()
    setMode('text')
  }, [stop])

  /** Vuelve a intentar con voz si el dispositivo la soporta. */
  const switchToVoice = useCallback(() => {
    const detected = detectSpeechMode()
    setMode(detected)
    if (detected === 'text') setNotice('Tu navegador no permite dictar por voz. Escribe el comando.')
    return detected
  }, [])

  // Al desmontar: nunca dejar el micrófono abierto.
  useEffect(
    () => () => {
      manualStop.current = true
      webRef.current?.abort()
      if (Capacitor.isNativePlatform()) {
        void NativeSpeech.stop().catch(() => undefined)
        void NativeSpeech.removeAllListeners().catch(() => undefined)
      }
    },
    [],
  )

  return {
    mode,
    listening,
    transcript,
    notice,
    setTranscript: update,
    start,
    stop,
    switchToText,
    switchToVoice,
  }
}

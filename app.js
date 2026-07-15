// Buddy AI - Standalone PWA Voice Assistant Engine

// Local Storage Keys
const CONFIG_KEY = 'buddy_config';
const ALARMS_KEY = 'buddy_alarms';
const EVENTS_KEY = 'buddy_events';
const CONTACTS_KEY = 'buddy_contacts';
const HISTORY_KEY = 'buddy_history';

// Default configuration
const DEFAULT_CONFIG = {
    assistant_name: "Buddy",
    personality: "Friendly",
    voice_name: "",
    voice_pitch: 1.0,
    voice_rate: 1.0,
    gemini_api_key: "",
    voice_lock_enabled: false,
    voice_profile: null // { meanMFCC: [...], meanPitch: 150 }
};

// Global variables
let config = {};
let alarms = [];
let events = [];
let contacts = [];
let chatHistory = [];

let audioContext = null;
let analyser = null;
let micStream = null;
let isListening = false;
let isSpeaking = false;
let isThinking = false;
let recognition = null;
let speechVoices = [];

// Dynamic background wake-word listening
let backgroundRecognition = null;
let isBackgroundListening = false;

// Biometric enrollment recording state
let enrollAudioContext = null;
let enrollAnalyser = null;
let enrollStream = null;
let isEnrollRecording = false;
let enrollBuffer = [];
let enrollLength = 0;
let enrollScriptProcessor = null;

// Biometric verify recording buffers
let verifyBuffer = [];
let verifyLength = 0;
let verifyScriptProcessor = null;

// DOM Elements
const assistantOrb = document.getElementById('assistant-orb');
const micTrigger = document.getElementById('mic-trigger');
const micIcon = document.getElementById('mic-icon');
const speechStatusText = document.getElementById('speech-status-text');
const voiceAuthNote = document.getElementById('voice-auth-note');
const batteryStatusEl = document.getElementById('battery-status');
const securityStatusEl = document.getElementById('security-status');
const onlineStatusEl = document.getElementById('online-status');
const manualTextInput = document.getElementById('manual-text-input');
const sendTextBtn = document.getElementById('send-text-btn');
const chatHistoryContainer = document.getElementById('chat-history-container');
const clearChatBtn = document.getElementById('clear-chat-btn');
const learningTipText = document.getElementById('learning-tip-text');

// Settings Drawer Elements
const settingsDrawer = document.getElementById('settings-drawer');
const openSettingsBtn = document.getElementById('open-settings-btn');
const closeSettingsBtn = document.getElementById('close-settings-btn');
const saveSettingsBtn = document.getElementById('save-settings-btn');
const setAssistantName = document.getElementById('set-assistant-name');
const setPersonality = document.getElementById('set-personality');
const setVoice = document.getElementById('set-voice');
const setPitch = document.getElementById('set-pitch');
const setRate = document.getElementById('set-rate');
const setGeminiKey = document.getElementById('set-gemini-key');
const voiceLockCheckbox = document.getElementById('voice-lock-enabled');
const enrollRecordBtn = document.getElementById('enroll-record-btn');
const enrollStatusText = document.getElementById('enroll-status-text');

// Modals
const alarmModal = document.getElementById('alarm-modal');
const eventModal = document.getElementById('event-modal');
const contactModal = document.getElementById('contact-modal');
const addAlarmBtn = document.getElementById('add-alarm-btn');
const addEventBtn = document.getElementById('add-event-btn');
const addContactBtn = document.getElementById('add-contact-btn');
const closeAlarmModal = document.getElementById('close-alarm-modal');
const closeEventModal = document.getElementById('close-event-modal');
const closeContactModal = document.getElementById('close-contact-modal');

// Canvases
const mainCanvas = document.getElementById('visualizer-canvas');
const mainCanvasCtx = mainCanvas.getContext('2d');
const enrollCanvas = document.getElementById('enroll-audio-canvas');
const enrollCanvasCtx = enrollCanvas.getContext('2d');

// --- PWA Service Worker Registration ---
if ('serviceWorker' in navigator) {
    window.addEventListener('load', () => {
        navigator.serviceWorker.register('./sw.js').then((reg) => {
            console.log('ServiceWorker registered with scope:', reg.scope);
        }).catch((err) => {
            console.warn('ServiceWorker registration failed:', err);
        });
    });
}

// --- INITIALIZATION ---
window.addEventListener('DOMContentLoaded', async () => {
    loadAllData();
    setupSpeechSynthesis();
    setupSpeechRecognition();
    setupEventListeners();
    updateUIWidgets();
    startDeviceSimulations();
    
    // Visualizer Canvas setup
    resizeCanvases();
    window.addEventListener('resize', resizeCanvases);
    requestAnimationFrame(renderVisualizer);
    
    // Play startup confirmation and wake background listener
    setTimeout(() => {
        updateOrbState('idle');
        startBackgroundListening();
    }, 1000);
});

function resizeCanvases() {
    mainCanvas.width = assistantOrb.clientWidth;
    mainCanvas.height = assistantOrb.clientHeight;
    enrollCanvas.width = enrollCanvas.parentElement.clientWidth;
    enrollCanvas.height = 50;
}

// --- DATA PERSISTENCE ---
function loadAllData() {
    config = JSON.parse(localStorage.getItem(CONFIG_KEY)) || { ...DEFAULT_CONFIG };
    alarms = JSON.parse(localStorage.getItem(ALARMS_KEY)) || [
        { id: 1, title: "Morning Alarm", time: "07:30", type: "alarm", active: true },
        { id: 2, title: "Walk the Dog", time: "17:00", type: "reminder", active: true }
    ];
    events = JSON.parse(localStorage.getItem(EVENTS_KEY)) || [
        { id: 1, title: "Project Sync Meeting", date: new Date().toISOString().split('T')[0], time: "14:00", desc: "Build mobile voice assistant PWA" }
    ];
    contacts = JSON.parse(localStorage.getItem(CONTACTS_KEY)) || [
        { id: 1, name: "Mom", phone: "+15550101", email: "mom@example.com" }
    ];
    chatHistory = JSON.parse(localStorage.getItem(HISTORY_KEY)) || [
        { role: 'bot', text: `System Ready. Say "Hey ${config.assistant_name}" or tap the microphone to talk!`, time: "System Online" }
    ];
    
    // Sync config values to settings UI
    setAssistantName.value = config.assistant_name;
    setPersonality.value = config.personality;
    setPitch.value = config.voice_pitch;
    setRate.value = config.voice_rate;
    setGeminiKey.value = config.gemini_api_key;
    
    if (config.voice_profile) {
        enrollStatusText.textContent = "Voice print enrolled successfully.";
        enrollStatusText.style.color = "var(--accent-cyan)";
        voiceLockCheckbox.disabled = false;
        voiceLockCheckbox.checked = config.voice_lock_enabled;
        
        voiceAuthNote.textContent = "Voice Lock is ACTIVE";
        voiceAuthNote.style.color = "var(--accent-purple)";
        securityStatusEl.innerHTML = '<i class="fa-solid fa-lock locked"></i> <span>Locked</span>';
    } else {
        enrollStatusText.textContent = "Voice print unregistered.";
        voiceLockCheckbox.disabled = true;
        voiceLockCheckbox.checked = false;
        voiceAuthNote.textContent = "Voice Lock is inactive";
        voiceAuthNote.style.color = "var(--text-secondary)";
        securityStatusEl.innerHTML = '<i class="fa-solid fa-lock-open unlocked"></i> <span>Unlocked</span>';
    }
}

function saveData(key, data) {
    localStorage.setItem(key, JSON.stringify(data));
}

// --- STATE MANAGEMENT ---
function updateOrbState(state) {
    assistantOrb.className = 'orb-outer';
    isListening = false;
    isSpeaking = false;
    isThinking = false;
    
    if (state === 'listening') {
        assistantOrb.classList.add('state-listening');
        speechStatusText.textContent = "Listening...";
        micIcon.className = 'fa-solid fa-microphone';
        isListening = true;
    } else if (state === 'thinking') {
        assistantOrb.classList.add('state-thinking');
        speechStatusText.textContent = "Thinking...";
        micIcon.className = 'fa-solid fa-rotate-right';
        isThinking = true;
    } else if (state === 'speaking') {
        assistantOrb.classList.add('state-speaking');
        speechStatusText.textContent = `${config.assistant_name} is speaking...`;
        micIcon.className = 'fa-solid fa-volume-high';
        isSpeaking = true;
    } else {
        assistantOrb.classList.add('state-idle');
        speechStatusText.textContent = `Say "Hey ${config.assistant_name}"`;
        micIcon.className = 'fa-solid fa-microphone';
    }
}

// --- SIRI WAKE CHIME ---
function playWakeChime() {
    try {
        const ctx = new (window.AudioContext || window.webkitAudioContext)();
        const osc1 = ctx.createOscillator();
        const osc2 = ctx.createOscillator();
        const gainNode = ctx.createGain();
        
        osc1.type = 'sine';
        osc2.type = 'sine';
        osc1.frequency.setValueAtTime(440, ctx.currentTime);     // A4
        osc2.frequency.setValueAtTime(880, ctx.currentTime + 0.08); // A5 (octave higher)
        
        gainNode.gain.setValueAtTime(0, ctx.currentTime);
        gainNode.gain.linearRampToValueAtTime(0.15, ctx.currentTime + 0.02);
        gainNode.gain.setValueAtTime(0.15, ctx.currentTime + 0.08);
        gainNode.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.35);
        
        osc1.connect(gainNode);
        osc2.connect(gainNode);
        gainNode.connect(ctx.destination);
        
        osc1.start(ctx.currentTime);
        osc1.stop(ctx.currentTime + 0.08);
        osc2.start(ctx.currentTime + 0.08);
        osc2.stop(ctx.currentTime + 0.35);
    } catch (e) {
        console.error("Wake chime synthesis failed:", e);
    }
}

// --- SPEECH SYSTEM (STT & TTS) ---
function setupSpeechSynthesis() {
    const getVoices = () => {
        speechVoices = window.speechSynthesis.getVoices();
        setVoice.innerHTML = '';
        speechVoices.forEach((voice) => {
            const option = document.createElement('option');
            option.value = voice.name;
            option.textContent = `${voice.name} (${voice.lang})`;
            if (config.voice_name === voice.name) {
                option.selected = true;
            }
            setVoice.appendChild(option);
        });
    };
    getVoices();
    if (window.speechSynthesis.onvoiceschanged !== undefined) {
        window.speechSynthesis.onvoiceschanged = getVoices;
    }
}

function speak(text) {
    if (!text) return;
    window.speechSynthesis.cancel(); // Abort previous speech
    
    stopBackgroundListening();
    updateOrbState('speaking');
    isSpeaking = true;
    
    const utterance = new SpeechSynthesisUtterance(text);
    if (config.voice_name) {
        const voice = speechVoices.find(v => v.name === config.voice_name);
        if (voice) utterance.voice = voice;
    }
    utterance.pitch = parseFloat(config.voice_pitch);
    utterance.rate = parseFloat(config.voice_rate);
    
    utterance.onend = () => {
        isSpeaking = false;
        updateOrbState('idle');
        startBackgroundListening();
    };
    utterance.onerror = () => {
        isSpeaking = false;
        updateOrbState('idle');
        startBackgroundListening();
    };
    
    window.speechSynthesis.speak(utterance);
}

function setupSpeechRecognition() {
    if (!('webkitSpeechRecognition' in window || 'SpeechRecognition' in window)) {
        console.warn("Speech Recognition not supported in this browser.");
        return;
    }
}

// --- DYNAMIC WAKE-WORD ACTIVATION ---
function startBackgroundListening() {
    if (isBackgroundListening || isListening || isSpeaking || isThinking) return;
    
    const SpeechRec = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SpeechRec) return;
    
    backgroundRecognition = new SpeechRec();
    backgroundRecognition.continuous = true;
    backgroundRecognition.interimResults = false;
    backgroundRecognition.lang = 'en-US';
    
    backgroundRecognition.onstart = () => {
        isBackgroundListening = true;
        console.log("Background wake-word detection listening...");
    };
    
    backgroundRecognition.onresult = (e) => {
        const resultText = e.results[e.resultIndex][0].transcript.toLowerCase().trim();
        console.log("Background ambient heard:", resultText);
        
        const name = config.assistant_name.toLowerCase();
        const triggers = [`hey ${name}`, `ok ${name}`, name];
        
        if (triggers.some(trig => resultText.includes(trig))) {
            stopBackgroundListening();
            playWakeChime();
            setTimeout(() => {
                startActiveListening();
            }, 300);
        }
    };
    
    backgroundRecognition.onend = () => {
        isBackgroundListening = false;
        if (!isListening && !isSpeaking && !isThinking) {
            startBackgroundListening();
        }
    };
    
    backgroundRecognition.onerror = (err) => {
        console.warn("Background mic error:", err.error);
    };
    
    backgroundRecognition.start();
}

function stopBackgroundListening() {
    if (backgroundRecognition) {
        try {
            backgroundRecognition.abort();
        } catch (e) {}
        backgroundRecognition = null;
    }
    isBackgroundListening = false;
}

// --- ACTIVE LISTENING & BIOMETRICS CAPTURE ---
async function initAudioContext() {
    if (audioContext) return;
    try {
        audioContext = new (window.AudioContext || window.webkitAudioContext)();
        analyser = audioContext.createAnalyser();
        analyser.fftSize = 256;
    } catch (e) {
        console.error("Web Audio API context launch failed:", e);
    }
}

async function startActiveListening() {
    if (isListening) return;
    stopBackgroundListening();
    window.speechSynthesis.cancel();
    
    await initAudioContext();
    updateOrbState('listening');
    
    try {
        micStream = await navigator.mediaDevices.getUserMedia({ audio: true });
        const source = audioContext.createMediaStreamSource(micStream);
        source.connect(analyser);
        
        // Setup raw verification buffer recorder
        verifyBuffer = [];
        verifyLength = 0;
        verifyScriptProcessor = audioContext.createScriptProcessor(4096, 1, 1);
        verifyScriptProcessor.onaudioprocess = (e) => {
            if (isListening) {
                const data = e.inputBuffer.getChannelData(0);
                verifyBuffer.push(new Float32Array(data));
                verifyLength += data.length;
            }
        };
        source.connect(verifyScriptProcessor);
        verifyScriptProcessor.connect(audioContext.destination);
        
    } catch (e) {
        console.error("Microphone capture failed:", e);
        updateOrbState('idle');
        startBackgroundListening();
        return;
    }
    
    const SpeechRec = window.SpeechRecognition || window.webkitSpeechRecognition;
    recognition = new SpeechRec();
    recognition.continuous = false;
    recognition.interimResults = false;
    recognition.lang = 'en-US';
    
    let commandText = "";
    
    recognition.onresult = (e) => {
        commandText = e.results[0][0].transcript;
    };
    
    recognition.onend = async () => {
        // Disconnect audio capture
        if (verifyScriptProcessor) {
            verifyScriptProcessor.disconnect();
            verifyScriptProcessor = null;
        }
        if (micStream) {
            micStream.getTracks().forEach(track => track.stop());
            micStream = null;
        }
        
        if (!commandText) {
            updateOrbState('idle');
            startBackgroundListening();
            return;
        }
        
        addChatMessage('user', commandText);
        updateOrbState('thinking');
        
        // Voice verification check
        if (config.voice_lock_enabled && config.voice_profile) {
            const samples = new Float32Array(verifyLength);
            let offset = 0;
            for (let i = 0; i < verifyBuffer.length; i++) {
                samples.set(verifyBuffer[i], offset);
                offset += verifyBuffer[i].length;
            }
            
            const sr = audioContext.sampleRate;
            const mfcc = extractMFCC(samples, sr);
            const pitch = estimatePitch(samples, sr);
            
            const auth = verifyVoiceWav(config.voice_profile, mfcc, pitch);
            console.log("Biometric verification result:", auth);
            
            if (auth.verified) {
                voiceAuthNote.textContent = `Access Granted: Match Score ${Math.round(auth.score * 100)}%`;
                voiceAuthNote.style.color = "var(--accent-cyan)";
                securityStatusEl.innerHTML = '<i class="fa-solid fa-lock-open unlocked"></i> <span>Verified</span>';
            } else {
                const score = Math.round(auth.score * 100);
                voiceAuthNote.textContent = `Access Denied: Voice mismatch (${score}%)`;
                voiceAuthNote.style.color = "var(--accent-red)";
                securityStatusEl.innerHTML = '<i class="fa-solid fa-lock locked"></i> <span>Locked</span>';
                
                const errMsg = "Identity verification failed. I cannot execute commands for unregistered voices.";
                addChatMessage('bot', errMsg);
                speak(errMsg);
                return;
            }
        }
        
        await handleCommand(commandText);
    };
    
    recognition.onerror = () => {
        updateOrbState('idle');
        startBackgroundListening();
    };
    
    recognition.start();
}

// --- BIOMETRIC ENROLLMENT WIZARD ---
async function startEnrollRecording() {
    if (isEnrollRecording) return;
    await initAudioContext();
    
    try {
        enrollStream = await navigator.mediaDevices.getUserMedia({ audio: true });
        enrollAudioContext = audioContext;
        enrollAnalyser = enrollAudioContext.createAnalyser();
        enrollAnalyser.fftSize = 256;
        
        const source = enrollAudioContext.createMediaStreamSource(enrollStream);
        source.connect(enrollAnalyser);
        
        enrollBuffer = [];
        enrollLength = 0;
        enrollScriptProcessor = enrollAudioContext.createScriptProcessor(4096, 1, 1);
        enrollScriptProcessor.onaudioprocess = (e) => {
            const data = e.inputBuffer.getChannelData(0);
            enrollBuffer.push(new Float32Array(data));
            enrollLength += data.length;
        };
        source.connect(enrollScriptProcessor);
        enrollScriptProcessor.connect(enrollAudioContext.destination);
        
        isEnrollRecording = true;
        enrollRecordBtn.innerHTML = '<i class="fa-solid fa-stop"></i> Stop & Save Voice Print';
        enrollRecordBtn.style.background = 'var(--accent-red)';
        enrollStatusText.textContent = "Recording voice print... speak passphrase now.";
        enrollStatusText.style.color = "var(--accent-red)";
        
        // Start rendering small wizard canvas
        drawEnrollVisuals();
    } catch (e) {
        console.error("Enroll mic access denied:", e);
        enrollStatusText.textContent = "Mic access denied.";
    }
}

function stopEnrollRecording() {
    if (!isEnrollRecording) return;
    
    if (enrollScriptProcessor) {
        enrollScriptProcessor.disconnect();
        enrollScriptProcessor = null;
    }
    if (enrollStream) {
        enrollStream.getTracks().forEach(track => track.stop());
        enrollStream = null;
    }
    
    isEnrollRecording = false;
    enrollRecordBtn.innerHTML = '<i class="fa-solid fa-microphone"></i> Hold to Record Passphrase';
    enrollRecordBtn.style.background = 'linear-gradient(135deg, var(--accent-cyan), var(--accent-blue))';
    
    // Save voice print profile
    const samples = new Float32Array(enrollLength);
    let offset = 0;
    for (let i = 0; i < enrollBuffer.length; i++) {
        samples.set(enrollBuffer[i], offset);
        offset += enrollBuffer[i].length;
    }
    
    const sr = enrollAudioContext.sampleRate;
    const mfcc = extractMFCC(samples, sr);
    const pitch = estimatePitch(samples, sr);
    
    if (mfcc.length === 0 || pitch <= 0) {
        enrollStatusText.textContent = "Enrollment failed. Speak clearly and try again.";
        enrollStatusText.style.color = "var(--accent-red)";
        return;
    }
    
    // Compute mean MFCC profile
    const numCep = mfcc[0].length;
    const meanMFCC = new Float32Array(numCep);
    for (let j = 0; j < numCep; j++) {
        let sum = 0;
        for (let i = 0; i < mfcc.length; i++) {
            sum += mfcc[i][j];
        }
        meanMFCC[j] = sum / mfcc.length;
    }
    
    config.voice_profile = {
        meanMFCC: Array.from(meanMFCC),
        meanPitch: pitch
    };
    
    saveData(CONFIG_KEY, config);
    enrollStatusText.textContent = "Voice print enrolled successfully.";
    enrollStatusText.style.color = "var(--accent-cyan)";
    voiceLockCheckbox.disabled = false;
}

function drawEnrollVisuals() {
    if (!isEnrollRecording) return;
    requestAnimationFrame(drawEnrollVisuals);
    
    const width = enrollCanvas.width;
    const height = enrollCanvas.height;
    enrollCanvasCtx.clearRect(0, 0, width, height);
    
    const bufferLength = enrollAnalyser.frequencyBinCount;
    const dataArray = new Uint8Array(bufferLength);
    enrollAnalyser.getByteTimeDomainData(dataArray);
    
    enrollCanvasCtx.lineWidth = 2;
    enrollCanvasCtx.strokeStyle = 'rgba(255, 51, 102, 0.8)';
    enrollCanvasCtx.beginPath();
    
    const sliceWidth = width / bufferLength;
    let x = 0;
    
    for (let i = 0; i < bufferLength; i++) {
        const v = dataArray[i] / 128.0;
        const y = (v * height) / 2;
        
        if (i === 0) {
            enrollCanvasCtx.moveTo(x, y);
        } else {
            enrollCanvasCtx.lineTo(x, y);
        }
        x += sliceWidth;
    }
    
    enrollCanvasCtx.lineTo(width, height / 2);
    enrollCanvasCtx.stroke();
}

// --- COMMAND PIPELINE (MOBILE INTENTS) ---
async function handleCommand(text) {
    const cleanText = text.trim();
    
    // Regex Matching for Mobile Intents
    const callMatch = cleanText.match(/call\s+([a-zA-Z\s]+)/i);
    const smsMatch = cleanText.match(/(?:text|message|msg)\s+([a-zA-Z\s]+)\s+(?:saying|message|msg|body)?\s*(.+)/i);
    const openMatch = cleanText.match(/open\s+(.+)/i);
    
    if (callMatch) {
        // CALL INTENT
        const name = callMatch[1].trim();
        const contact = contacts.find(c => c.name.toLowerCase() === name.toLowerCase());
        if (contact) {
            const msg = `Calling ${contact.name} now...`;
            addChatMessage('bot', msg);
            speak(msg);
            setTimeout(() => {
                window.location.href = `tel:${contact.phone}`;
            }, 1000);
        } else {
            const msg = `Sorry, I couldn't find "${name}" in your contacts list.`;
            addChatMessage('bot', msg);
            speak(msg);
        }
        return;
    }
    
    if (smsMatch) {
        // SMS INTENT
        const name = smsMatch[1].trim();
        const body = smsMatch[2].trim();
        const contact = contacts.find(c => c.name.toLowerCase() === name.toLowerCase());
        if (contact) {
            const msg = `Opening message for ${contact.name}...`;
            addChatMessage('bot', msg);
            speak(msg);
            setTimeout(() => {
                window.location.href = `sms:${contact.phone}?body=${encodeURIComponent(body)}`;
            }, 1000);
        } else {
            const msg = `Sorry, I couldn't find "${name}" in your contacts list.`;
            addChatMessage('bot', msg);
            speak(msg);
        }
        return;
    }
    
    if (openMatch) {
        // OPEN INTENT
        const app = openMatch[1].toLowerCase().trim();
        let url = "";
        let appName = "";
        
        if (app.includes("youtube")) {
            url = "https://youtube.com";
            appName = "YouTube";
        } else if (app.includes("google")) {
            url = "https://google.com";
            appName = "Google Search";
        } else if (app.includes("gmail") || app.includes("email") || app.includes("mail")) {
            url = "https://mail.google.com";
            appName = "Gmail";
        } else if (app.includes("map")) {
            url = "https://maps.google.com";
            appName = "Google Maps";
        } else if (app.includes("weather")) {
            url = "https://weather.com";
            appName = "Weather Channel";
        }
        
        if (url) {
            const msg = `Opening ${appName} now.`;
            addChatMessage('bot', msg);
            speak(msg);
            setTimeout(() => {
                window.open(url, '_blank');
            }, 1000);
        } else {
            // Search query fallback
            const msg = `Searching Google for "${openMatch[1]}"...`;
            addChatMessage('bot', msg);
            speak(msg);
            setTimeout(() => {
                window.open(`https://google.com/search?q=${encodeURIComponent(openMatch[1])}`, '_blank');
            }, 1000);
        }
        return;
    }
    
    // Conversational Fallback (Gemini API or local rules)
    await getGeminiResponse(cleanText);
}

// --- CONVERSATIONAL CORE (GEMINI CLIENT) ---
async function getGeminiResponse(prompt) {
    if (!config.gemini_api_key) {
        // Offline / serverless local fallback responses
        let reply = "";
        const lower = prompt.toLowerCase();
        
        if (lower.includes("hello") || lower.includes("hi")) {
            reply = `Hello! I am ${config.assistant_name}. Please enter your Gemini API key in settings to unlock my full brain!`;
        } else if (lower.includes("your name") || lower.includes("who are you")) {
            reply = `I am ${config.assistant_name}, your personal voice assistant.`;
        } else if (lower.includes("alarm")) {
            reply = `You currently have ${alarms.length} alarms configured.`;
        } else if (lower.includes("time") || lower.includes("date")) {
            reply = `The current local time is ${new Date().toLocaleTimeString()}.`;
        } else {
            reply = `I heard "${prompt}". Add a Gemini API key in settings to unlock complete voice conversations.`;
        }
        
        addChatMessage('bot', reply);
        speak(reply);
        return;
    }
    
    // Call Google Gemini API directly from browser (serverless!)
    const url = `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${config.gemini_api_key}`;
    
    // Personality description mapping
    let styleText = "friendly, helpful, and enthusiastic";
    if (config.personality === "Professional") styleText = "strictly professional, direct, and concise";
    if (config.personality === "Sarcastic") styleText = "humorously sarcastic, witty, and dry";
    if (config.personality === "Robotic") styleText = "technical, cold, and robotic";
    
    const systemPrompt = `You are ${config.assistant_name}, a voice assistant on a mobile device. Your speech tone must be ${styleText}. Keep answers helpful, conversational, and under 3 sentences max so they sound natural when spoken.`;
    
    // Conversational memory (last 4 turns)
    const contents = [];
    const recentHistory = chatHistory.slice(-6);
    recentHistory.forEach(h => {
        if (h.role === 'user') {
            contents.push({ role: 'user', parts: [{ text: h.text }] });
        } else if (h.role === 'bot' && !h.text.includes("System Ready") && !h.text.includes("Identity verification failed")) {
            contents.push({ role: 'model', parts: [{ text: h.text }] });
        }
    });
    // Add current prompt
    contents.push({ role: 'user', parts: [{ text: prompt }] });
    
    try {
        const res = await fetch(url, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                contents: contents,
                systemInstruction: { parts: [{ text: systemPrompt }] }
            })
        });
        
        const data = await res.json();
        let reply = data.candidates[0].content.parts[0].text;
        
        addChatMessage('bot', reply);
        speak(reply);
    } catch (e) {
        console.error("Gemini API call failed:", e);
        const reply = "Sorry, I had trouble reaching my conversational engine. Please check your API key.";
        addChatMessage('bot', reply);
        speak(reply);
    }
}

// --- RENDERING VISUALIZER ORB ---
function renderVisualizer() {
    requestAnimationFrame(renderVisualizer);
    
    const w = mainCanvas.width;
    const h = mainCanvas.height;
    mainCanvasCtx.clearRect(0, 0, w, h);
    
    const cx = w / 2;
    const cy = h / 2;
    const time = Date.now() * 0.003;
    
    if (isListening && analyser) {
        // Pulsing red wave
        const length = analyser.frequencyBinCount;
        const data = new Uint8Array(length);
        analyser.getByteFrequencyData(data);
        
        mainCanvasCtx.beginPath();
        const baseR = 55;
        const maxH = 20;
        for (let i = 0; i <= length; i++) {
            const angle = (i / length) * Math.PI * 2;
            const energy = data[i % length] / 255.0;
            const r = baseR + energy * maxH;
            const x = cx + Math.cos(angle) * r;
            const y = cy + Math.sin(angle) * r;
            if (i === 0) mainCanvasCtx.moveTo(x, y);
            else mainCanvasCtx.lineTo(x, y);
        }
        mainCanvasCtx.closePath();
        mainCanvasCtx.lineWidth = 3;
        mainCanvasCtx.strokeStyle = 'var(--accent-red)';
        mainCanvasCtx.shadowBlur = 12;
        mainCanvasCtx.shadowColor = 'var(--accent-red)';
        mainCanvasCtx.stroke();
        mainCanvasCtx.shadowBlur = 0;
        
    } else if (isSpeaking) {
        // Rotating purple/cyan spectrum waves
        mainCanvasCtx.beginPath();
        const baseR = 58;
        for (let i = 0; i <= 60; i++) {
            const angle = (i / 60) * Math.PI * 2;
            const r = baseR + Math.sin(angle * 5 + time * 2) * Math.cos(angle * 2 + time) * 8;
            const x = cx + Math.cos(angle) * r;
            const y = cy + Math.sin(angle) * r;
            if (i === 0) mainCanvasCtx.moveTo(x, y);
            else mainCanvasCtx.lineTo(x, y);
        }
        mainCanvasCtx.closePath();
        mainCanvasCtx.lineWidth = 3;
        mainCanvasCtx.strokeStyle = 'var(--accent-purple)';
        mainCanvasCtx.shadowBlur = 12;
        mainCanvasCtx.shadowColor = 'var(--accent-purple)';
        mainCanvasCtx.stroke();
        mainCanvasCtx.shadowBlur = 0;
        
    } else if (isThinking) {
        // Spinning amber circle
        mainCanvasCtx.beginPath();
        const r = 58;
        mainCanvasCtx.arc(cx, cy, r, time, time + Math.PI * 1.5);
        mainCanvasCtx.lineWidth = 3;
        mainCanvasCtx.strokeStyle = 'var(--accent-yellow)';
        mainCanvasCtx.shadowBlur = 12;
        mainCanvasCtx.shadowColor = 'var(--accent-yellow)';
        mainCanvasCtx.stroke();
        mainCanvasCtx.shadowBlur = 0;
        
    } else {
        // Idle pulsating cyan circle
        const scale = 1 + Math.sin(time) * 0.04;
        mainCanvasCtx.beginPath();
        mainCanvasCtx.arc(cx, cy, 58 * scale, 0, Math.PI * 2);
        mainCanvasCtx.lineWidth = 2;
        mainCanvasCtx.strokeStyle = 'var(--accent-cyan)';
        mainCanvasCtx.shadowBlur = 8;
        mainCanvasCtx.shadowColor = 'var(--accent-cyan)';
        mainCanvasCtx.stroke();
        mainCanvasCtx.shadowBlur = 0;
    }
}

// --- WIDGETS UPDATING & DIALOGUE ---
function updateUIWidgets() {
    // 1. Alarms Widget
    const alarmsList = document.getElementById('alarms-list');
    alarmsList.innerHTML = '';
    alarms.forEach(a => {
        const row = document.createElement('div');
        row.className = 'widget-row';
        row.innerHTML = `
            <div class="row-info">
                <div class="row-title">${a.title}</div>
                <div class="row-subtitle"><i class="fa-solid fa-bell"></i> ${a.time} (${a.type})</div>
            </div>
            <div class="row-actions">
                <input type="checkbox" class="alarm-toggle" data-id="${a.id}" ${a.active ? 'checked' : ''}>
                <button class="delete-btn delete-alarm" data-id="${a.id}"><i class="fa-regular fa-trash-can"></i></button>
            </div>
        `;
        alarmsList.appendChild(row);
    });
    
    // 2. Calendar Widget
    const calendarList = document.getElementById('calendar-list');
    calendarList.innerHTML = '';
    events.forEach(e => {
        const row = document.createElement('div');
        row.className = 'widget-row';
        row.innerHTML = `
            <div class="row-info">
                <div class="row-title">${e.title}</div>
                <div class="row-subtitle"><i class="fa-solid fa-calendar"></i> ${e.date} @ ${e.time}</div>
            </div>
            <div class="row-actions">
                <button class="delete-btn delete-event" data-id="${e.id}"><i class="fa-regular fa-trash-can"></i></button>
            </div>
        `;
        calendarList.appendChild(row);
    });
    
    // 3. Contacts Widget
    const contactsList = document.getElementById('contacts-list');
    contactsList.innerHTML = '';
    contacts.forEach(c => {
        const row = document.createElement('div');
        row.className = 'widget-row';
        row.innerHTML = `
            <div class="row-info">
                <div class="row-title">${c.name}</div>
                <div class="row-subtitle"><i class="fa-solid fa-phone"></i> ${c.phone}</div>
            </div>
            <div class="row-actions">
                <button class="delete-btn delete-contact" data-id="${c.id}"><i class="fa-regular fa-trash-can"></i></button>
            </div>
        `;
        contactsList.appendChild(row);
    });
    
    // Render Chat history
    renderChatBubbleHistory();
}

function addChatMessage(role, text) {
    const time = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    chatHistory.push({ role, text, time });
    saveData(HISTORY_KEY, chatHistory);
    renderChatBubbleHistory();
}

function renderChatBubbleHistory() {
    chatHistoryContainer.innerHTML = '';
    chatHistory.forEach(bubble => {
        const div = document.createElement('div');
        div.className = `chat-bubble ${bubble.role === 'user' ? 'user-msg' : 'bot-msg'}`;
        div.innerHTML = `
            <div class="bubble-content">${bubble.text}</div>
            <span class="bubble-time">${bubble.role === 'user' ? 'You' : config.assistant_name.toLowerCase()} at ${bubble.time}</span>
        `;
        chatHistoryContainer.appendChild(div);
    });
    chatHistoryContainer.scrollTop = chatHistoryContainer.scrollHeight;
}

// --- EVENT LISTENERS ---
function setupEventListeners() {
    // Microphone click trigger
    micTrigger.addEventListener('click', async () => {
        if (isListening) return;
        
        // Unlock Web Speech Synthesis on iOS/Safari
        try {
            const silentUtterance = new SpeechSynthesisUtterance("");
            window.speechSynthesis.speak(silentUtterance);
        } catch (e) {}
        
        // Unlock Web Audio Context
        await initAudioContext();
        if (audioContext && audioContext.state === 'suspended') {
            await audioContext.resume();
        }
        
        startActiveListening();
    });
    
    // Text inputs
    sendTextBtn.addEventListener('click', () => {
        // Unlock Web Speech Synthesis on iOS/Safari
        try {
            const silentUtterance = new SpeechSynthesisUtterance("");
            window.speechSynthesis.speak(silentUtterance);
        } catch (e) {}
        
        const txt = manualTextInput.value.trim();
        if (txt) {
            manualTextInput.value = '';
            addChatMessage('user', txt);
            handleCommand(txt);
        }
    });
    manualTextInput.addEventListener('keypress', (e) => {
        if (e.key === 'Enter') {
            sendTextBtn.click();
        }
    });
    
    // Clear chat log
    clearChatBtn.addEventListener('click', () => {
        chatHistory = [{ role: 'bot', text: `Chat cleared.`, time: "System Clean" }];
        saveData(HISTORY_KEY, chatHistory);
        renderChatBubbleHistory();
    });
    
    // Drawer triggers
    openSettingsBtn.addEventListener('click', () => settingsDrawer.classList.add('open'));
    closeSettingsBtn.addEventListener('click', () => settingsDrawer.classList.remove('open'));
    
    // Save Settings Drawer configuration
    saveSettingsBtn.addEventListener('click', () => {
        config.assistant_name = setAssistantName.value.trim() || "Buddy";
        config.personality = setPersonality.value;
        config.voice_name = setVoice.value;
        config.voice_pitch = setPitch.value;
        config.voice_rate = setRate.value;
        config.gemini_api_key = setGeminiKey.value.trim();
        config.voice_lock_enabled = voiceLockCheckbox.checked;
        
        saveData(CONFIG_KEY, config);
        settingsDrawer.classList.remove('open');
        
        loadAllData();
        addChatMessage('bot', `Configuration updated successfully.`);
    });
    
    // Biometric Record events
    enrollRecordBtn.addEventListener('mousedown', startEnrollRecording);
    enrollRecordBtn.addEventListener('mouseup', stopEnrollRecording);
    enrollRecordBtn.addEventListener('touchstart', (e) => {
        e.preventDefault();
        startEnrollRecording();
    });
    enrollRecordBtn.addEventListener('touchend', (e) => {
        e.preventDefault();
        stopEnrollRecording();
    });
    
    // Toggle Security Enabled
    voiceLockCheckbox.addEventListener('change', () => {
        config.voice_lock_enabled = voiceLockCheckbox.checked;
        saveData(CONFIG_KEY, config);
        loadAllData();
    });
    
    // Modal controls (Add forms triggers)
    addAlarmBtn.addEventListener('click', () => alarmModal.classList.add('open'));
    closeAlarmModal.addEventListener('click', () => alarmModal.classList.remove('open'));
    document.getElementById('submit-alarm-btn').addEventListener('click', () => {
        const title = document.getElementById('alarm-title').value.trim() || "Alarm";
        const time = document.getElementById('alarm-time').value;
        const type = document.getElementById('alarm-type').value;
        
        alarms.push({ id: Date.now(), title, time, type, active: true });
        saveData(ALARMS_KEY, alarms);
        updateUIWidgets();
        alarmModal.classList.remove('open');
    });
    
    addEventBtn.addEventListener('click', () => eventModal.classList.add('open'));
    closeEventModal.addEventListener('click', () => eventModal.classList.remove('open'));
    document.getElementById('submit-event-btn').addEventListener('click', () => {
        const title = document.getElementById('event-title').value.trim() || "Meeting";
        const date = document.getElementById('event-date').value || new Date().toISOString().split('T')[0];
        const time = document.getElementById('event-time').value;
        const desc = document.getElementById('event-desc').value.trim() || "";
        
        events.push({ id: Date.now(), title, date, time, desc });
        saveData(EVENTS_KEY, events);
        updateUIWidgets();
        eventModal.classList.remove('open');
    });
    
    addContactBtn.addEventListener('click', () => contactModal.classList.add('open'));
    closeContactModal.addEventListener('click', () => contactModal.classList.remove('open'));
    document.getElementById('submit-contact-btn').addEventListener('click', () => {
        const name = document.getElementById('contact-name').value.trim() || "Anonymous";
        const phone = document.getElementById('contact-phone').value.trim() || "+1555";
        const email = document.getElementById('contact-email').value.trim() || "";
        
        contacts.push({ id: Date.now(), name, phone, email });
        saveData(CONTACTS_KEY, contacts);
        updateUIWidgets();
        contactModal.classList.remove('open');
    });
    
    // Delete buttons dynamic listener (using delegation)
    document.addEventListener('click', (e) => {
        const deleteAlarmBtn = e.target.closest('.delete-alarm');
        if (deleteAlarmBtn) {
            const id = parseInt(deleteAlarmBtn.dataset.id);
            alarms = alarms.filter(a => a.id !== id);
            saveData(ALARMS_KEY, alarms);
            updateUIWidgets();
            return;
        }
        const deleteEventBtn = e.target.closest('.delete-event');
        if (deleteEventBtn) {
            const id = parseInt(deleteEventBtn.dataset.id);
            events = events.filter(ev => ev.id !== id);
            saveData(EVENTS_KEY, events);
            updateUIWidgets();
            return;
        }
        const deleteContactBtn = e.target.closest('.delete-contact');
        if (deleteContactBtn) {
            const id = parseInt(deleteContactBtn.closest('.delete-contact').dataset.id);
            contacts = contacts.filter(c => c.id !== id);
            saveData(CONTACTS_KEY, contacts);
            updateUIWidgets();
            return;
        }
        
        // Alarm checkbox state toggling
        if (e.target.classList.contains('alarm-toggle')) {
            const id = parseInt(e.target.dataset.id);
            const alarm = alarms.find(a => a.id === id);
            if (alarm) {
                alarm.active = e.target.checked;
                saveData(ALARMS_KEY, alarms);
            }
        }
    });
}

// --- STATUS SIMULATOR & SUGGESTIONS ---
function startDeviceSimulations() {
    // Battery Status Simulation
    const updateBattery = () => {
        if ('getBattery' in navigator) {
            navigator.getBattery().then(bat => {
                const pct = Math.round(bat.level * 100);
                batteryStatusEl.querySelector('span').textContent = `${pct}%`;
                batteryStatusEl.querySelector('i').className = pct > 80 ? 'fa-solid fa-battery-full' : 
                                                              pct > 40 ? 'fa-solid fa-battery-three-quarters' : 'fa-solid fa-battery-quarter';
            });
        } else {
            // Simulated baseline if getBattery API is unavailable (iOS WebKit)
            const simulatedPct = 85;
            batteryStatusEl.querySelector('span').textContent = `${simulatedPct}%`;
        }
    };
    updateBattery();
    setInterval(updateBattery, 60000);
    
    // Dynamic Suggestions Tip list based on lists size
    const tips = [
        "Say: 'Open Google' to quickly search the web.",
        "Say: 'Call Mom' to pre-fill your mobile dialer.",
        "Say: 'Text Mom saying Hello' to draft messages quickly.",
        "Renaming your assistant in settings changes the wake-word!",
        "You can slide your settings speeds to make the voice match your style."
    ];
    let tipIdx = 0;
    setInterval(() => {
        tipIdx = (tipIdx + 1) % tips.length;
        learningTipText.textContent = tips[tipIdx];
    }, 15000);
}

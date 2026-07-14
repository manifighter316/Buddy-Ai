// biometrics.js - Standalone client-side speaker verification DSP library

// --- Cooley-Tukey Radix-2 FFT ---
function fft(re, im) {
    const n = re.length;
    if (n <= 1) return;
    
    const reEven = new Float32Array(n / 2);
    const imEven = new Float32Array(n / 2);
    const reOdd = new Float32Array(n / 2);
    const imOdd = new Float32Array(n / 2);
    
    for (let i = 0; i < n / 2; i++) {
        reEven[i] = re[2 * i];
        imEven[i] = im[2 * i];
        reOdd[i] = re[2 * i + 1];
        imOdd[i] = im[2 * i + 1];
    }
    
    fft(reEven, imEven);
    fft(reOdd, imOdd);
    
    for (let k = 0; k < n / 2; k++) {
        const theta = -2 * Math.PI * k / n;
        const wRe = Math.cos(theta);
        const wIm = Math.sin(theta);
        
        const tRe = wRe * reOdd[k] - wIm * imOdd[k];
        const tIm = wRe * imOdd[k] + wIm * reOdd[k];
        
        re[k] = reEven[k] + tRe;
        im[k] = imEven[k] + tIm;
        re[k + n / 2] = reEven[k] - tRe;
        im[k + n / 2] = imEven[k] - tIm;
    }
}

// --- Mel-Frequency Cepstral Coefficients (MFCC) Extraction ---
function hzToMel(hz) {
    return 2595 * Math.log10(1 + hz / 700);
}

function melToHz(mel) {
    return 700 * (Math.pow(10, mel / 2595) - 1);
}

/**
 * Extracts 13 Mel-Frequency Cepstral Coefficients from a float32 audio channel buffer.
 */
function extractMFCC(signal, sampleRate, numCep = 13, numFilters = 26, frameSizeSec = 0.025, frameStrideSec = 0.01) {
    if (!signal || signal.length === 0) return [];
    
    // 1. Pre-emphasis
    const preEmphasis = 0.97;
    const emphasized = new Float32Array(signal.length);
    emphasized[0] = signal[0];
    for (let i = 1; i < signal.length; i++) {
        emphasized[i] = signal[i] - preEmphasis * signal[i - 1];
    }
    
    // 2. Framing
    const frameLength = Math.round(frameSizeSec * sampleRate);
    const frameStep = Math.round(frameStrideSec * sampleRate);
    const signalLength = emphasized.length;
    
    let numFrames;
    if (signalLength <= frameLength) {
        numFrames = 1;
    } else {
        numFrames = Math.ceil(Math.abs(signalLength - frameLength) / frameStep) + 1;
    }
    
    const padSignalLength = (numFrames - 1) * frameStep + frameLength;
    const padSignal = new Float32Array(padSignalLength);
    padSignal.set(emphasized);
    
    const nfft = 512;
    const halfNfft = nfft / 2 + 1;
    
    // Hamming window caches
    const hamming = new Float32Array(frameLength);
    for (let i = 0; i < frameLength; i++) {
        hamming[i] = 0.54 - 0.46 * Math.cos((2 * Math.PI * i) / (frameLength - 1));
    }
    
    // Create Mel-filterbank matrix
    const lowMel = hzToMel(0);
    const highMel = hzToMel(sampleRate / 2);
    const melPoints = new Float32Array(numFilters + 2);
    for (let i = 0; i < numFilters + 2; i++) {
        melPoints[i] = lowMel + (i * (highMel - lowMel)) / (numFilters + 1);
    }
    
    const binPoints = new Int32Array(numFilters + 2);
    for (let i = 0; i < numFilters + 2; i++) {
        binPoints[i] = Math.floor(((nfft + 1) * melToHz(melPoints[i])) / sampleRate);
    }
    
    const fbank = Array.from({ length: numFilters }, () => new Float32Array(halfNfft));
    for (let m = 1; m <= numFilters; m++) {
        const fMinus = binPoints[m - 1];
        const fCurrent = binPoints[m];
        const fPlus = binPoints[m + 1];
        
        for (let k = fMinus; k < fCurrent; k++) {
            fbank[m - 1][k] = (k - binPoints[m - 1]) / (binPoints[m] - binPoints[m - 1]);
        }
        for (let k = fCurrent; k < fPlus; k++) {
            fbank[m - 1][k] = (binPoints[m + 1] - k) / (binPoints[m + 1] - binPoints[m]);
        }
    }
    
    // DCT-II matrix cache
    const dctMatrix = Array.from({ length: numFilters }, () => new Float32Array(numCep));
    for (let i = 0; i < numFilters; i++) {
        for (let j = 0; j < numCep; j++) {
            dctMatrix[i][j] = Math.cos((Math.PI * j * (2 * i + 1)) / (2 * numFilters));
        }
    }
    
    const mfccFrames = [];
    
    // Process each frame
    for (let f = 0; f < numFrames; f++) {
        const start = f * frameStep;
        const re = new Float32Array(nfft);
        const im = new Float32Array(nfft);
        
        // Populate frame with windowing
        for (let i = 0; i < frameLength; i++) {
            if (start + i < padSignalLength) {
                re[i] = padSignal[start + i] * hamming[i];
            }
        }
        
        // Radix-2 FFT
        fft(re, im);
        
        // Power spectrum
        const powFrames = new Float32Array(halfNfft);
        for (let i = 0; i < halfNfft; i++) {
            const mag = Math.sqrt(re[i] * re[i] + im[i] * im[i]);
            powFrames[i] = (mag * mag) / nfft;
        }
        
        // Mel filterbank dot-products
        const filterBanks = new Float32Array(numFilters);
        const eps = 2.220446049250313e-16; // np.finfo(float).eps
        for (let m = 0; m < numFilters; m++) {
            let energy = 0;
            for (let k = 0; k < halfNfft; k++) {
                energy += powFrames[k] * fbank[m][k];
            }
            if (energy === 0) energy = eps;
            filterBanks[m] = 20 * Math.log10(energy);
        }
        
        // Discrete Cosine Transform (DCT-II)
        const mfcc = new Float32Array(numCep);
        for (let j = 0; j < numCep; j++) {
            let val = 0;
            for (let i = 0; i < numFilters; i++) {
                val += filterBanks[i] * dctMatrix[i][j];
            }
            mfcc[j] = val;
        }
        
        mfccFrames.push(mfcc);
    }
    
    return mfccFrames;
}

// --- Autocorrelation Pitch Estimator ---
function estimatePitch(signal, sampleRate) {
    if (!signal || signal.length === 0) return 0.0;
    
    const frameLength = Math.round(0.03 * sampleRate); // 30ms frames
    const frameStep = Math.round(0.015 * sampleRate);  // 15ms stride
    const pitches = [];
    
    const minLag = Math.floor(sampleRate / 400); // 400Hz max
    const maxLag = Math.floor(sampleRate / 50);  // 50Hz min
    
    // Helper standard deviation
    function getStdDev(arr, mean) {
        let sumSq = 0;
        for (let i = 0; i < arr.length; i++) {
            const d = arr[i] - mean;
            sumSq += d * d;
        }
        return Math.sqrt(sumSq / arr.length);
    }
    
    for (let start = 0; start < signal.length - frameLength; start += frameStep) {
        const frame = signal.slice(start, start + frameLength);
        
        // Center frame around its mean
        let sum = 0;
        for (let i = 0; i < frame.length; i++) sum += frame[i];
        const mean = sum / frame.length;
        for (let i = 0; i < frame.length; i++) frame[i] -= mean;
        
        // Energy thresholding (ignore silence)
        const std = getStdDev(frame, 0);
        if (std < 0.005) continue; // float normalized standard deviation
        
        // Compute autocorrelation for lags up to maxLag
        const corr = new Float32Array(frameLength);
        for (let lag = 0; lag < maxLag; lag++) {
            let c = 0;
            for (let i = 0; i < frameLength - lag; i++) {
                c += frame[i] * frame[i + lag];
            }
            corr[lag] = c;
        }
        
        // Find peak in human pitch range [minLag, maxLag]
        let maxVal = -Infinity;
        let peakLag = -1;
        for (let lag = minLag; lag < maxLag; lag++) {
            if (corr[lag] > maxVal) {
                maxVal = corr[lag];
                peakLag = lag;
            }
        }
        
        if (corr[0] > 0 && peakLag !== -1) {
            const corrStrength = corr[peakLag] / corr[0];
            if (corrStrength > 0.35) { // Valid pitch detection
                const pitch = sampleRate / peakLag;
                pitches.push(pitch);
            }
        }
    }
    
    if (pitches.length === 0) return 0.0;
    
    // Return median pitch
    pitches.sort((a, b) => a - b);
    const mid = Math.floor(pitches.length / 2);
    return pitches.length % 2 !== 0 ? pitches[mid] : (pitches[mid - 1] + pitches[mid]) / 2;
}

// --- Dynamic Voice Verification (Euclidean Distance + Smooth Pitch Penalty) ---
function verifyVoiceWav(enrollProfile, testMFCC, testPitch, threshold = 0.75) {
    if (!enrollProfile || !enrollProfile.meanMFCC || !testMFCC || testMFCC.length === 0) {
        return { verified: false, score: 0.0, details: { error: "Invalid profile or test audio features" } };
    }
    
    // Compute mean MFCC vector of test frames
    const numCep = enrollProfile.meanMFCC.length;
    const meanTest = new Float32Array(numCep);
    for (let j = 0; j < numCep; j++) {
        let sum = 0;
        for (let i = 0; i < testMFCC.length; i++) {
            sum += testMFCC[i][j];
        }
        meanTest[j] = sum / testMFCC.length;
    }
    
    // Slice out coefficient 0 (c_0) to ensure volume-invariance
    let sqSum = 0;
    for (let j = 1; j < numCep; j++) {
        const diff = enrollProfile.meanMFCC[j] - meanTest[j];
        sqSum += diff * diff;
    }
    const euclideanDist = Math.sqrt(sqSum);
    
    // Exponential similarity mapping for timbre score
    const timbreScore = Math.exp(-0.003 * euclideanDist);
    
    // Pitch check and smooth exponential penalty
    const enrolledPitch = enrollProfile.meanPitch || 0.0;
    let pitchPenalty = 1.0;
    let pitchMatch = true;
    let pitchDiff = 0.0;
    const pitchTolerance = 45.0; // Allowed variation in Hz without penalty
    
    if (enrolledPitch > 0 && testPitch > 0) {
        pitchDiff = Math.abs(enrolledPitch - testPitch);
        if (pitchDiff > pitchTolerance) {
            // Decay score exponentially beyond the pitch tolerance
            pitchPenalty = Math.exp(-0.015 * (pitchDiff - pitchTolerance));
            pitchMatch = false;
        }
    }
    
    // Combined score
    const finalScore = timbreScore * pitchPenalty;
    const verified = finalScore >= threshold;
    
    return {
        verified: verified,
        score: finalScore,
        details: {
            euclideanDistance: Math.round(euclideanDist * 10000) / 10000,
            timbreSimilarity: Math.round(timbreScore * 10000) / 10000,
            pitchMatch: pitchMatch || pitchDiff <= pitchTolerance,
            pitchDifferenceHz: Math.round(pitchDiff * 100) / 100,
            enrolledPitch: Math.round(enrolledPitch * 100) / 100,
            testPitch: Math.round(testPitch * 100) / 100,
            pitchPenalty: Math.round(pitchPenalty * 10000) / 10000,
            threshold: threshold
        }
    };
}

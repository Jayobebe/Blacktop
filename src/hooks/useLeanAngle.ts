import { noteMotionGranted } from '@/lib/motionPermission';
import { useState, useEffect, useRef, useCallback } from 'react';

interface LeanAngleState {
  currentLean: number; // Degrees, positive = right, negative = left (after calibration)
  rawLean: number; // Raw lean before calibration offset
  maxLeanLeft: number; // Max lean to the left (positive value)
  maxLeanRight: number; // Max lean to the right (positive value)
  isSupported: boolean;
  permissionGranted: boolean;
  isCalibrated: boolean; // Whether zero calibration has been applied
}

const SMOOTHING_FACTOR = 0.3;

/**
 * Lean with the phone in portrait, in degrees (+ right), from the orientation event's beta and gamma.
 *
 * Lean is how far the phone's side-to-side axis (the one lying across the bike) is off level, whatever angle
 * the phone is tilted back at on its mount. In landscape that axis is the phone's long one and its tilt is
 * beta itself. In portrait it's the short one, and its tilt is asin(cos(beta) x sin(gamma)).
 *
 * It used to be read as gamma on its own, which is only right for a phone lying flat. Gamma is measured after
 * beta, so the more upright the phone stands the more it swings for the same lean: on a mount tilted back 20
 * degrees from upright, a 10 degree lean read 27, and at 10 degrees back it read 45. That was the "super
 * sensitive" lean bar in portrait. This has no blind spots, so a phone near flat or tipped past upright no
 * longer needs its samples thrown away or its sign flipped by hand.
 */
export function portraitLean(beta: number, gamma: number): number {
  const rad = Math.PI / 180;
  return Math.asin(Math.max(-1, Math.min(1, Math.cos(beta * rad) * Math.sin(gamma * rad)))) / rad;
}

/** Which way up the screen is drawn, in degrees. Also read by the G-force meter, so the two always agree. */
export function getScreenOrientationAngle(): number {
  const angle =
    screen.orientation && typeof screen.orientation.angle === 'number'
      ? screen.orientation.angle
      : typeof window.orientation === 'number'
        ? window.orientation
        : 0;

  // Fallback: on some browsers (esp. iOS) orientation angle can be unreliable in PWAs.
  // Use viewport orientation to infer landscape when needed.
  const isLandscape =
    (typeof window.matchMedia === 'function' && window.matchMedia('(orientation: landscape)').matches) ||
    window.innerWidth > window.innerHeight;

  if (isLandscape && (angle === 0 || angle === 180)) return 90;
  return angle;
}

/**
 * `displayIntervalMs`: minimum ms between React updates (sampling itself stays at the sensor's full rate).
 * `onSample`: the lean ten times a second outside React, for recording it however seldom the screen is drawn.
 */
export function useLeanAngle(isActive: boolean = false, displayIntervalMs: number = 50, onSample?: (lean: number) => void) {
  const onSampleRef = useRef(onSample);
  onSampleRef.current = onSample;
  const lastSampleRef = useRef(0);
  const displayIntervalRef = useRef(displayIntervalMs);
  displayIntervalRef.current = displayIntervalMs;
  const [state, setState] = useState<LeanAngleState>({
    currentLean: 0,
    rawLean: 0,
    maxLeanLeft: 0,
    maxLeanRight: 0,
    isSupported: false,
    permissionGranted: false,
    isCalibrated: false,
  });

  const smoothedLean = useRef(0);
  const rawLeanRef = useRef(0); // Store raw lean for calibration
  const maxLeanLeftRef = useRef(0);
  const maxLeanRightRef = useRef(0);
  const orientationAngleRef = useRef(getScreenOrientationAngle());
  const calibrationOffsetRef = useRef(0); // Offset to subtract from raw readings
  const lastEmitRef = useRef(0);

  const requestPermission = useCallback(async () => {
    if (typeof DeviceOrientationEvent === 'undefined') {
      console.log('[LeanAngle] DeviceOrientationEvent not supported');
      return false;
    }

    if (typeof (DeviceOrientationEvent as any).requestPermission === 'function') {
      try {
        const permission = await (DeviceOrientationEvent as any).requestPermission();
        if (permission === 'granted') {
          noteMotionGranted();
          setState(prev => ({ ...prev, permissionGranted: true, isSupported: true }));
          return true;
        }
        console.log('[LeanAngle] Permission denied');
        return false;
      } catch (err) {
        console.error('[LeanAngle] Permission request failed:', err);
        return false;
      }
    }

    setState(prev => ({ ...prev, permissionGranted: true, isSupported: true }));
    return true;
  }, []);

  // Zero/calibrate the sensor - sets current position as 0°
  const calibrate = useCallback(() => {
    calibrationOffsetRef.current = rawLeanRef.current;
    // Reset max values when calibrating
    maxLeanLeftRef.current = 0;
    maxLeanRightRef.current = 0;
    smoothedLean.current = 0;
    setState(prev => ({
      ...prev,
      currentLean: 0,
      maxLeanLeft: 0,
      maxLeanRight: 0,
      isCalibrated: true,
    }));
    console.log('[LeanAngle] Calibrated - offset set to:', calibrationOffsetRef.current);
  }, []);

  // Reset calibration and max values
  const resetMax = useCallback(() => {
    maxLeanLeftRef.current = 0;
    maxLeanRightRef.current = 0;
    smoothedLean.current = 0;
    // Note: Don't reset calibration offset here - user might want to keep it
    setState(prev => ({
      ...prev,
      currentLean: 0,
      maxLeanLeft: 0,
      maxLeanRight: 0,
    }));
  }, []);

  // Clear calibration offset completely
  const clearCalibration = useCallback(() => {
    calibrationOffsetRef.current = 0;
    maxLeanLeftRef.current = 0;
    maxLeanRightRef.current = 0;
    smoothedLean.current = 0;
    setState(prev => ({
      ...prev,
      currentLean: 0,
      maxLeanLeft: 0,
      maxLeanRight: 0,
      isCalibrated: false,
    }));
    console.log('[LeanAngle] Calibration cleared');
  }, []);

  // Track screen orientation changes
  useEffect(() => {
    const updateOrientation = () => {
      orientationAngleRef.current = getScreenOrientationAngle();
      smoothedLean.current = 0;
      console.log('[LeanAngle] Orientation changed:', orientationAngleRef.current);
    };

    if (screen.orientation) {
      screen.orientation.addEventListener('change', updateOrientation);
    }
    window.addEventListener('orientationchange', updateOrientation);

    return () => {
      if (screen.orientation) {
        screen.orientation.removeEventListener('change', updateOrientation);
      }
      window.removeEventListener('orientationchange', updateOrientation);
    };
  }, []);

  useEffect(() => {
    if (!isActive) return;

    if (typeof DeviceOrientationEvent === 'undefined') {
      console.log('[LeanAngle] Not supported on this device');
      return;
    }

    setState(prev => ({ ...prev, isSupported: true }));

    const handleOrientation = (event: DeviceOrientationEvent) => {
      const { alpha, beta, gamma } = event;
      
      if (beta === null || gamma === null) return;

      const screenAngle = orientationAngleRef.current;
      
      let rawLean: number;
      let isScreenFacingUser: boolean;
      
      if (screenAngle === 0 || screenAngle === 180) {
        // Portrait orientation: the tilt of the phone's short axis (see portraitLean).
        isScreenFacingUser = true;
        rawLean = portraitLean(beta, gamma);
        if (screenAngle === 180) {
          rawLean = -rawLean;
        }
      } else {
        // Landscape orientation (90° or 270°/-90°)
        // In landscape, lean angle comes from beta (phone rotation around its long axis)
        // The phone is "facing user" as long as it's not completely flat or flipped
        // We use a more permissive check since we want to track extreme lean angles
        isScreenFacingUser = true; // Always track in landscape - beta gives us the lean directly
        
        if (screenAngle === 90) {
          // Landscape left (home button on right)
          rawLean = beta;
        } else {
          // Landscape right (home button on left) - screenAngle === -90 or 270
          rawLean = -beta;
        }
        // No gamma correction needed - beta directly measures lean in landscape
      }
      
      // Clamp raw lean
      rawLean = Math.max(-90, Math.min(90, rawLean));
      
      // Store raw lean for calibration reference
      rawLeanRef.current = rawLean;
      
      // Apply calibration offset
      let calibratedLean = rawLean - calibrationOffsetRef.current;
      
      // Clamp calibrated lean too
      calibratedLean = Math.max(-90, Math.min(90, calibratedLean));

      // Apply smoothing to calibrated value
      smoothedLean.current = smoothedLean.current + SMOOTHING_FACTOR * (calibratedLean - smoothedLean.current);
      
      const currentLean = Math.round(smoothedLean.current);
      
      // Track max lean angles (only when screen is facing user)
      if (isScreenFacingUser) {
        if (currentLean < 0) {
          const leftAngle = Math.abs(currentLean);
          if (leftAngle > maxLeanLeftRef.current) {
            maxLeanLeftRef.current = leftAngle;
          }
        } else if (currentLean > 0) {
          if (currentLean > maxLeanRightRef.current) {
            maxLeanRightRef.current = currentLean;
          }
        }
      }

      // Sampling stays at full rate (smoothing + max); screen updates capped by displayIntervalMs to save battery.
      const now = performance.now();
      if (onSampleRef.current && now - lastSampleRef.current >= 95) {
        lastSampleRef.current = now;
        onSampleRef.current(currentLean);
      }
      if (now - lastEmitRef.current < displayIntervalRef.current) return;
      lastEmitRef.current = now;
      setState(prev => (
        prev.currentLean === currentLean && prev.maxLeanLeft === maxLeanLeftRef.current &&
        prev.maxLeanRight === maxLeanRightRef.current && prev.permissionGranted
          ? prev
          : {
              ...prev,
              currentLean,
              rawLean: Math.round(rawLean),
              maxLeanLeft: maxLeanLeftRef.current,
              maxLeanRight: maxLeanRightRef.current,
              permissionGranted: true,
            }
      ));
    };

    window.addEventListener('deviceorientation', handleOrientation, true);

    return () => {
      window.removeEventListener('deviceorientation', handleOrientation, true);
    };
  }, [isActive]);

  const maxLean = Math.max(state.maxLeanLeft, state.maxLeanRight);

  return {
    ...state,
    maxLean,
    requestPermission,
    resetMax,
    calibrate, // Zero the sensor at current position
    clearCalibration, // Remove calibration offset
  };
}

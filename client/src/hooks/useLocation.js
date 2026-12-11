import { useCallback, useState } from 'react';

const lookupAreaName = async (latitude, longitude) => {
    try {
        const res = await fetch(
            `https://nominatim.openstreetmap.org/reverse?format=json&zoom=16&lat=${latitude}&lon=${longitude}`
        );
        if (!res.ok) return null;
        const data = await res.json();
        const a = data.address || {};
        const area = a.suburb || a.neighbourhood || a.quarter || a.village || a.road;
        const city = a.city || a.town || a.county || a.state_district;
        const parts = [area, city].filter(Boolean);
        return parts.length > 0 ? parts.join(', ') : null;
    } catch {
        return null;
    }
};

const LOCATION_STORAGE_KEY = 'locallens_location';

const readStoredLocation = () => {
    try {
        const raw = localStorage.getItem(LOCATION_STORAGE_KEY);
        if (!raw) return { location: null, localityName: null };
        const parsed = JSON.parse(raw);
        if (typeof parsed?.latitude !== 'number' || typeof parsed?.longitude !== 'number') {
            return { location: null, localityName: null };
        }
        return {
            location: { latitude: parsed.latitude, longitude: parsed.longitude },
            localityName: parsed.localityName || null,
        };
    } catch {
        return { location: null, localityName: null };
    }
};

const writeStoredLocation = (location, localityName) => {
    try {
        if (!location) {
            localStorage.removeItem(LOCATION_STORAGE_KEY);
            return;
        }
        localStorage.setItem(
            LOCATION_STORAGE_KEY,
            JSON.stringify({ latitude: location.latitude, longitude: location.longitude, localityName })
        );
    } catch {
        // storage full or unavailable — location just won't persist
    }
};

function useLocation() {
    const [stored] = useState(readStoredLocation);
    const [location, setLocation] = useState(stored.location);
    const [localityName, setLocalityName] = useState(stored.localityName);
    const [status, setStatus] = useState(stored.location ? 'granted' : 'idle');
    const [error, setError] = useState(null);
    const [pickerOpen, setPickerOpen] = useState(false);

    const requestLocation = useCallback(() => {
        if (!navigator.geolocation) {
            setStatus('unavailable');
            setError('Geolocation is not supported by this browser.');
            setPickerOpen(true);
            return;
        }

        setStatus('locating');
        setError(null);

        navigator.geolocation.getCurrentPosition(
            async (position) => {
                const { latitude, longitude } = position.coords;
                setLocation({ latitude, longitude });
                writeStoredLocation({ latitude, longitude }, 'Your current location');
                setLocalityName('Your current location');
                setStatus('granted');

                const name = await lookupAreaName(latitude, longitude);
                if (name) {
                    setLocalityName(name);
                    writeStoredLocation({ latitude, longitude }, name);
                }
            },
            (err) => {
                if (err.code === err.PERMISSION_DENIED) {
                    setStatus('denied');
                    setError('Location permission was denied.');
                } else {
                    setStatus('unavailable');
                    setError('Unable to get your location.');
                }
                setPickerOpen(true);
            },
            {
                enableHighAccuracy: true,
                timeout: 10000,
                maximumAge: 300000,
            }
        );
    }, []);

    const setManualLocation = useCallback((manualLocation) => {
        setLocation({
            latitude: manualLocation.latitude,
            longitude: manualLocation.longitude,
        });
        setLocalityName(manualLocation.localityName);
        writeStoredLocation(
            { latitude: manualLocation.latitude, longitude: manualLocation.longitude },
            manualLocation.localityName
        );
        setStatus('manual');
        setError(null);
        setPickerOpen(false);
    }, []);

    const openPicker = useCallback(() => setPickerOpen(true), []);
    const closePicker = useCallback(() => setPickerOpen(false), []);

    return {
        location,
        localityName,
        status,
        error,
        pickerOpen,
        requestLocation,
        setManualLocation,
        openPicker,
        closePicker,
    };
}

export default useLocation;




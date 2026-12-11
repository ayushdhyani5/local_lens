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

function useLocation() {
    const [location, setLocation] = useState(null);
    const [localityName, setLocalityName] = useState(null);
    const [status, setStatus] = useState('idle');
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
                setLocalityName('Your current location');
                setStatus('granted');

                const name = await lookupAreaName(latitude, longitude);
                if (name) setLocalityName(name);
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




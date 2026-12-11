import { useState } from 'react';
import { MapPin, Search, X } from 'lucide-react';
import './ManualLocationPicker.css';

const shortName = (displayName) =>
    displayName
        .split(',')
        .slice(0, 2)
        .map((part) => part.trim())
        .join(', ');

function ManualLocationPicker({ onSelect, onClose }) {
    const [search, setSearch] = useState('');
    const [results, setResults] = useState([]);
    const [loading, setLoading] = useState(false);
    const [error, setError] = useState('');

    const searchLocation = async (e) => {
        e.preventDefault();
        if (!search.trim()) return;

        setLoading(true);
        setError('');
        setResults([]);

        try {
            const res = await fetch(
                `https://nominatim.openstreetmap.org/search?format=json&limit=5&q=${encodeURIComponent(
                    search.trim()
                )}`
            );
            const data = await res.json();

            if (data.length === 0) {
                setError('No places found. Try a nearby landmark or your city name.');
            } else {
                setResults(data);
            }
        } catch {
            setError('Search failed. Check your internet connection and try again.');
        } finally {
            setLoading(false);
        }
    };

    return (
        <div className="mlp-overlay" onClick={onClose}>
            <div
                className="mlp-modal"
                role="dialog"
                aria-modal="true"
                aria-labelledby="mlp-title"
                onClick={(e) => e.stopPropagation()}
            >
                <button type="button" className="mlp-close" onClick={onClose} aria-label="Close">
                    <X size={18} />
                </button>

                <h2 id="mlp-title">Choose your area</h2>
                <p className="mlp-text">
                    We couldn't get your location from the browser. Search for your
                    neighbourhood, a landmark or your city instead.
                </p>

                <form className="mlp-search" onSubmit={searchLocation}>
                    <input
                        type="text"
                        value={search}
                        onChange={(e) => setSearch(e.target.value)}
                        placeholder="e.g. Clock Tower, Dehradun"
                        autoFocus
                    />
                    <button type="submit" disabled={loading}>
                        <Search size={16} />
                        {loading ? 'Searching…' : 'Search'}
                    </button>
                </form>

                {error && <p className="mlp-status mlp-status-error">{error}</p>}

                {results.length > 0 && (
                    <ul className="mlp-results">
                        {results.map((place) => (
                            <li key={place.place_id}>
                                <button
                                    type="button"
                                    className="mlp-result"
                                    onClick={() =>
                                        onSelect({
                                            latitude: Number(place.lat),
                                            longitude: Number(place.lon),
                                            localityName: shortName(place.display_name),
                                        })
                                    }
                                >
                                    <MapPin size={16} />
                                    <span>{place.display_name}</span>
                                </button>
                            </li>
                        ))}
                    </ul>
                )}
            </div>
        </div>
    );
}

export default ManualLocationPicker;
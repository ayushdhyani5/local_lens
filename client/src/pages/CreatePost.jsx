import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { MapPin, LocateFixed, ImagePlus, X } from 'lucide-react';
import { useLocationContext } from '../context/LocationContext';
import { createPost } from '../services/postService';
import { CATEGORIES } from '../utils/formatters';
import BackButton from '../components/common/BackButton';
import './CreatePost.css';

const MAX_TITLE = 200;
const MAX_CONTENT = 5000;
const MAX_LOCALITY = 150;
const MAX_IMAGE_MB = 5;
const ALLOWED_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'image/gif'];

// Current local date-time in the format <input type="datetime-local"> expects
const nowLocal = () => {
    const d = new Date();
    d.setMinutes(d.getMinutes() - d.getTimezoneOffset());
    return d.toISOString().slice(0, 16);
};

function CreatePost() {
    const { location, localityName, requestLocation } = useLocationContext();
    const navigate = useNavigate();
    const queryClient = useQueryClient();

    const [form, setForm] = useState({
        title: '',
        content: '',
        category: 'COMMUNITY',
        locality: '',
        eventDate: '',
    });
    const [image, setImage] = useState(null);
    const [preview, setPreview] = useState(null);
    const [submitting, setSubmitting] = useState(false);
    const [error, setError] = useState('');
    const [fieldErrors, setFieldErrors] = useState({});

    // Make a temporary URL for the chosen image so we can show a preview.
    // The cleanup frees that URL when the image changes or the page closes.
    useEffect(() => {
        if (!image) {
            setPreview(null);
            return undefined;
        }
        const url = URL.createObjectURL(image);
        setPreview(url);
        return () => URL.revokeObjectURL(url);
    }, [image]);

    const handleChange = (e) => {
        setForm({ ...form, [e.target.name]: e.target.value });
    };

    const handleImage = (e) => {
        const file = e.target.files?.[0];
        e.target.value = ''; // lets the user pick the same file again later
        if (!file) return;

        if (!ALLOWED_TYPES.includes(file.type)) {
            setFieldErrors((prev) => ({ ...prev, image: 'Only JPEG, PNG, WEBP or GIF images are allowed.' }));
            return;
        }
        if (file.size > MAX_IMAGE_MB * 1024 * 1024) {
            setFieldErrors((prev) => ({ ...prev, image: `Image must be ${MAX_IMAGE_MB} MB or smaller.` }));
            return;
        }

        setFieldErrors((prev) => ({ ...prev, image: undefined }));
        setImage(file);
    };

    // Same rules as the backend, checked before sending
    const validate = () => {
        const errs = {};
        if (form.title.trim().length < 3) errs.title = 'Title must be at least 3 characters long';
        if (form.content.trim().length < 10) errs.content = 'Content must be at least 10 characters long';
        if (form.category === 'EVENT') {
            if (!form.eventDate) errs.event_date = 'Pick the event date and time';
            else if (new Date(form.eventDate) <= new Date()) errs.event_date = 'Event date must be in the future';
        }
        return errs;
    };

    const handleSubmit = async (e) => {
        e.preventDefault();
        setError('');

        if (!location) {
            setError('We need your location to place this post.');
            return;
        }

        const errs = validate();
        setFieldErrors(errs);
        if (Object.keys(errs).length > 0) return;

        setSubmitting(true);
        try {
            await createPost({
                title: form.title.trim(),
                content: form.content.trim(),
                category: form.category,
                latitude: location.latitude,
                longitude: location.longitude,
                locality_name: form.locality.trim(),
                event_date:
                    form.category === 'EVENT' ? new Date(form.eventDate).toISOString() : undefined,
                image,
            });

            queryClient.invalidateQueries({ queryKey: ['feed'] }); // feed reloads with the new post
            navigate('/feed');
        } catch (err) {
            setError(err.message || 'Failed to create post. Please try again.');
            const map = {};
            (err.errors || []).forEach((item) => {
                map[item.field] = item.message;
            });
            setFieldErrors(map);
            setSubmitting(false);
        }
    };

    return (
        <div className="create-post">
            <div className="page-header">
                <BackButton />
                <h1>Create a post</h1>
            </div>

            {/* Where the post will be placed */}
            <div className={`cp-location ${location ? '' : 'cp-location-missing'}`}>
                <MapPin size={18} />
                <span>
                    {location
                        ? `Posting near: ${localityName || 'your current location'}`
                        : 'Location needed to post'}
                </span>
                <button type="button" onClick={requestLocation}>
                    <LocateFixed size={14} />
                    {location ? 'Refresh' : 'Get my location'}
                </button>
            </div>

            {error && <div className="cp-error-banner">{error}</div>}

            <form className="cp-card" onSubmit={handleSubmit} noValidate>
                {/* Category */}
                <label className="cp-label" htmlFor="cp-category">Category</label>
                <select
                    id="cp-category"
                    name="category"
                    className="cp-input"
                    value={form.category}
                    onChange={handleChange}
                >
                    {CATEGORIES.map((c) => (
                        <option key={c.value} value={c.value}>
                            {c.emoji} {c.label}
                        </option>
                    ))}
                </select>

                {/* Event date (only for EVENT) */}
                {form.category === 'EVENT' && (
                    <>
                        <label className="cp-label" htmlFor="cp-event-date">Event date & time</label>
                        <input
                            id="cp-event-date"
                            name="eventDate"
                            type="datetime-local"
                            className="cp-input"
                            min={nowLocal()}
                            value={form.eventDate}
                            onChange={handleChange}
                        />
                        {fieldErrors.event_date && <span className="cp-field-error">{fieldErrors.event_date}</span>}
                    </>
                )}

                {/* Title */}
                <label className="cp-label" htmlFor="cp-title">Title</label>
                <input
                    id="cp-title"
                    name="title"
                    type="text"
                    className="cp-input"
                    placeholder="What's happening?"
                    maxLength={MAX_TITLE}
                    value={form.title}
                    onChange={handleChange}
                />
                <div className="cp-meta">
                    <span className="cp-field-error">{fieldErrors.title}</span>
                    <span className="cp-counter">{form.title.length}/{MAX_TITLE}</span>
                </div>

                {/* Content */}
                <label className="cp-label" htmlFor="cp-content">Details</label>
                <textarea
                    id="cp-content"
                    name="content"
                    className="cp-input"
                    rows={6}
                    placeholder="Tell your neighbours what they should know…"
                    maxLength={MAX_CONTENT}
                    value={form.content}
                    onChange={handleChange}
                />
                <div className="cp-meta">
                    <span className="cp-field-error">{fieldErrors.content}</span>
                    <span className="cp-counter">{form.content.length}/{MAX_CONTENT}</span>
                </div>

                {/* Locality */}
                <label className="cp-label" htmlFor="cp-locality">Locality (optional)</label>
                <input
                    id="cp-locality"
                    name="locality"
                    type="text"
                    className="cp-input"
                    placeholder="e.g. Rajpur Road"
                    maxLength={MAX_LOCALITY}
                    value={form.locality}
                    onChange={handleChange}
                />
                {fieldErrors.locality_name && <span className="cp-field-error">{fieldErrors.locality_name}</span>}

                {/* Image */}
                <span className="cp-label">Photo (optional)</span>
                {preview ? (
                    <div className="cp-preview">
                        <img src={preview} alt="Selected" />
                        <button
                            type="button"
                            className="cp-preview-remove"
                            onClick={() => setImage(null)}
                            aria-label="Remove photo"
                            title="Remove photo"
                        >
                            <X size={16} />
                        </button>
                    </div>
                ) : (
                    <label className="cp-image-drop">
                        <ImagePlus size={24} />
                        <span>Click to add a photo</span>
                        <small>JPEG, PNG, WEBP or GIF, up to {MAX_IMAGE_MB} MB</small>
                        <input
                            type="file"
                            accept={ALLOWED_TYPES.join(',')}
                            onChange={handleImage}
                            hidden
                        />
                    </label>
                )}
                {fieldErrors.image && <span className="cp-field-error">{fieldErrors.image}</span>}

                <button type="submit" className="cp-submit" disabled={submitting || !location}>
                    {submitting ? 'Posting…' : 'Publish post'}
                </button>
            </form>
        </div>
    );
}

export default CreatePost;
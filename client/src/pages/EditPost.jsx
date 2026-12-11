import { useState } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useAuth } from '../context/AuthContext';
import { getPostById, updatePost } from '../services/postService';
import { CATEGORIES, toLocalInput } from '../utils/formatters';
import BackButton from '../components/common/BackButton';
import './CreatePost.css';

const MAX_TITLE = 200;
const MAX_CONTENT = 5000;

function EditPostForm({ post }) {
    const navigate = useNavigate();
    const queryClient = useQueryClient();
    const originalEventDate = post.event_date ? toLocalInput(post.event_date) : '';

    const [form, setForm] = useState({
        title: post.title,
        content: post.content,
        category: post.category,
        eventDate: originalEventDate,
    });
    const [saving, setSaving] = useState(false);
    const [error, setError] = useState('');
    const [fieldErrors, setFieldErrors] = useState({});

    const handleChange = (e) => {
        setForm({ ...form, [e.target.name]: e.target.value });
    };

    const validate = () => {
        const errs = {};
        if (form.title.trim().length < 3) errs.title = 'Title must be at least 3 characters long';
        if (form.content.trim().length < 10) errs.content = 'Content must be at least 10 characters long';
        if (form.category === 'EVENT') {
            if (!form.eventDate) {
                errs.event_date = 'Pick the event date and time';
            } else if (form.eventDate !== originalEventDate && new Date(form.eventDate) <= new Date()) {
                errs.event_date = 'Event date must be in the future';
            }
        }
        return errs;
    };

    const handleSubmit = async (e) => {
        e.preventDefault();
        setError('');

        const errs = validate();
        setFieldErrors(errs);
        if (Object.keys(errs).length > 0) return;

        // Only send what changed, so the post's expiry isn't reset for nothing
        const changes = {};
        const title = form.title.trim();
        const content = form.content.trim();
        if (title !== post.title) changes.title = title;
        if (content !== post.content) changes.content = content;
        if (form.category !== post.category) changes.category = form.category;
        if (form.category === 'EVENT' && form.eventDate !== originalEventDate) {
            changes.event_date = new Date(form.eventDate).toISOString();
        }

        if (Object.keys(changes).length === 0) {
            navigate(`/posts/${post.id}`);
            return;
        }

        setSaving(true);
        try {
            await updatePost(post.id, changes);
            queryClient.invalidateQueries({ queryKey: ['post', post.id] });
            queryClient.invalidateQueries({ queryKey: ['my-posts'] });
            queryClient.invalidateQueries({ queryKey: ['feed'] });
            navigate(`/posts/${post.id}`, { replace: true });
        } catch (err) {
            setError(err.message || 'Could not save your changes.');
            const map = {};
            (err.errors || []).forEach((item) => {
                map[item.field] = item.message;
            });
            setFieldErrors(map);
            setSaving(false);
        }
    };

    return (
        <>
            {error && <div className="cp-error-banner">{error}</div>}

            <form className="cp-card" onSubmit={handleSubmit} noValidate>
                <label className="cp-label" htmlFor="ep-category">Category</label>
                <select
                    id="ep-category"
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

                {form.category === 'EVENT' && (
                    <>
                        <label className="cp-label" htmlFor="ep-event-date">Event date & time</label>
                        <input
                            id="ep-event-date"
                            name="eventDate"
                            type="datetime-local"
                            className="cp-input"
                            min={toLocalInput(new Date())}
                            value={form.eventDate}
                            onChange={handleChange}
                        />
                        {fieldErrors.event_date && (
                            <span className="cp-field-error">{fieldErrors.event_date}</span>
                        )}
                    </>
                )}

                <label className="cp-label" htmlFor="ep-title">Title</label>
                <input
                    id="ep-title"
                    name="title"
                    type="text"
                    className="cp-input"
                    maxLength={MAX_TITLE}
                    value={form.title}
                    onChange={handleChange}
                />
                <div className="cp-meta">
                    <span className="cp-field-error">{fieldErrors.title}</span>
                    <span className="cp-counter">{form.title.length}/{MAX_TITLE}</span>
                </div>

                <label className="cp-label" htmlFor="ep-content">Details</label>
                <textarea
                    id="ep-content"
                    name="content"
                    className="cp-input"
                    rows={6}
                    maxLength={MAX_CONTENT}
                    value={form.content}
                    onChange={handleChange}
                />
                <div className="cp-meta">
                    <span className="cp-field-error">{fieldErrors.content}</span>
                    <span className="cp-counter">{form.content.length}/{MAX_CONTENT}</span>
                </div>

                <p className="cp-counter" style={{ marginTop: 'var(--space-3)' }}>
                    The location and photo can't be changed after posting.
                </p>

                <button type="submit" className="cp-submit" disabled={saving}>
                    {saving ? 'Saving…' : 'Save changes'}
                </button>
            </form>
        </>
    );
}

function EditPost() {
    const { id } = useParams();
    const { user } = useAuth();

    const { data: post, isPending, isError, error } = useQuery({
        queryKey: ['post', id, 'edit'],
        queryFn: () => getPostById(id),
    });

    const isOwner = !!post && !!user && post.author?.id === user.id;

    return (
        <div className="create-post">
            <div className="page-header">
                <BackButton fallback="/profile" />
                <h1>Edit post</h1>
            </div>

            {isPending && <p style={{ color: 'var(--text-muted)' }}>Loading…</p>}
            {isError && (
                <div className="cp-error-banner">{error.message || 'Could not load this post.'}</div>
            )}
            {post && !isOwner && (
                <div className="cp-error-banner">You can only edit your own posts.</div>
            )}
            {isOwner && <EditPostForm post={post} />}
        </div>
    );
}

export default EditPost;




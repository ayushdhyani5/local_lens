import { useState } from 'react';
import { submitAppeal } from '../../services/accountService';
import './AppealModal.css';

const MAX_REASON = 2000;

function AppealModal({ post, onClose, onSubmitted }) {
    const [reason, setReason] = useState('');
    const [submitting, setSubmitting] = useState(false);
    const [error, setError] = useState(null);

    const handleSubmit = async (e) => {
        e.preventDefault();
        setSubmitting(true);
        setError(null);

        try {
            const result = await submitAppeal(post.id, { reason: reason.trim() });
            onSubmitted(result);
        } catch (err) {
            setError(err.message || 'Failed to submit appeal.');
            setSubmitting(false);
        }
    };

    return (
        <div className="report-overlay" onClick={onClose}>
            <form
                className="report-modal"
                onClick={(e) => e.stopPropagation()}
                onSubmit={handleSubmit}
            >
                <h2>Appeal decision</h2>
                <p className="report-post-title">{post.title}</p>
                <p className="appeal-hint">
                    Explain why this decision should be reviewed again. A moderator will look at your appeal.
                </p>

                {error && <div className="report-error">{error}</div>}

                <label className="report-label" htmlFor="appeal-reason">
                    Your explanation
                </label>
                <textarea
                    id="appeal-reason"
                    className="report-input"
                    rows={5}
                    minLength={10}
                    maxLength={MAX_REASON}
                    required
                    value={reason}
                    onChange={(e) => setReason(e.target.value)}
                    placeholder="Tell us why this post should be reconsidered…"
                />
                <span className="report-counter">
                    {reason.length}/{MAX_REASON}
                </span>

                <div className="report-actions">
                    <button type="button" className="report-cancel" onClick={onClose}>
                        Cancel
                    </button>
                    <button type="submit" className="report-submit" disabled={submitting || reason.trim().length < 10}>
                        {submitting ? 'Submitting…' : 'Submit appeal'}
                    </button>
                </div>
            </form>
        </div>
    );
}

export default AppealModal;

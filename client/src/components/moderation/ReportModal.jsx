import { useState } from 'react';
import { REPORT_REASONS, reportPost } from '../../services/reportService';
import './ReportModal.css';

const MAX_DESCRIPTION = 1000;

function ReportModal({ post, onClose, onReported }) {
    const [reason, setReason] = useState(REPORT_REASONS[0].value);
    const [description, setDescription] = useState('');
    const [submitting, setSubmitting] = useState(false);
    const [error, setError] = useState(null);

    const handleSubmit = async (e) => {
        e.preventDefault();
        setSubmitting(true);
        setError(null);

        try {
            const result = await reportPost(post.id, {
                reason,
                description: description.trim() || undefined,
            });
            onReported(result);
        } catch (err) {
            setError(err.message || 'Failed to submit report.');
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
                <h2>Report post</h2>
                <p className="report-post-title">{post.title}</p>

                {error && <div className="report-error">{error}</div>}

                <label className="report-label" htmlFor="report-reason">
                    Reason
                </label>
                <select
                    id="report-reason"
                    className="report-input"
                    value={reason}
                    onChange={(e) => setReason(e.target.value)}
                >
                    {REPORT_REASONS.map((r) => (
                        <option key={r.value} value={r.value}>
                            {r.label}
                        </option>
                    ))}
                </select>

                <label className="report-label" htmlFor="report-description">
                    Details (optional)
                </label>
                <textarea
                    id="report-description"
                    className="report-input"
                    rows={4}
                    maxLength={MAX_DESCRIPTION}
                    value={description}
                    onChange={(e) => setDescription(e.target.value)}
                />
                <span className="report-counter">
                    {description.length}/{MAX_DESCRIPTION}
                </span>

                <div className="report-actions">
                    <button type="button" className="report-cancel" onClick={onClose}>
                        Cancel
                    </button>
                    <button type="submit" className="report-submit" disabled={submitting}>
                        {submitting ? 'Submitting...' : 'Submit report'}
                    </button>
                </div>
            </form>
        </div>
    );
}

export default ReportModal;

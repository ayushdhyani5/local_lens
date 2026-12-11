import { ChevronLeft, ChevronRight } from 'lucide-react';
import './Pagination.css';

function Pagination({ pagination, onChange, disabled = false }) {
    if (!pagination) return null;
    const { page, totalPages, hasPrevPage, hasNextPage } = pagination;
    if (totalPages <= 1 && page <= 1) return null;

    return (
        <div className="pagination">
            <button
                type="button"
                disabled={!hasPrevPage || disabled}
                onClick={() => onChange(page - 1)}
            >
                <ChevronLeft size={16} />
                Previous
            </button>
            <span>
                Page {page} of {totalPages}
            </span>
            <button
                type="button"
                disabled={!hasNextPage || disabled}
                onClick={() => onChange(page + 1)}
            >
                Next
                <ChevronRight size={16} />
            </button>
        </div>
    );
}

export default Pagination;
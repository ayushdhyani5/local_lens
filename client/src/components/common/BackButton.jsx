import { useNavigate, useLocation } from 'react-router-dom';
import { ArrowLeft } from 'lucide-react';
import './BackButton.css';

// Round arrow button that goes to the previous page.
// If the page was opened directly, it goes to the fallback page instead.
function BackButton({ fallback = '/feed' }) {
    const navigate = useNavigate();
    const location = useLocation();

    const handleClick = () => {
        if (location.key !== 'default') {
            navigate(-1);
        } else {
            navigate(fallback);
        }
    };

    return (
        <button
            type="button"
            className="back-button"
            onClick={handleClick}
            aria-label="Go back"
            title="Go back"
        >
            <ArrowLeft size={20} />
        </button>
    );
}

export default BackButton;
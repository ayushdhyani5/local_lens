import { Link } from 'react-router-dom';
import './NotFound.css';

function NotFound() {
    return (
        <div className="not-found">
            <p className="not-found-code">404</p>
            <h1>This page doesn't exist</h1>
            <p>The link may be broken, or the page may have been moved.</p>
            <div className="not-found-actions">
                <Link to="/feed" className="primary">Go to the feed</Link>
                <Link to="/">Home</Link>
            </div>
        </div>
    );
}

export default NotFound;



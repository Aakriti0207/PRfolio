import Link from "next/link";
import { GitPullRequest } from "lucide-react";

export default function NotFound() {
  return (
    <main className="public-page" id="main-content">
      <div className="public-message">
        <GitPullRequest size={30} aria-hidden="true" />
        <h1>Profile not found</h1>
        <p>This portfolio is unpublished, private, or the address is incorrect.</p>
        <Link className="public-pagination-button" href="/">Back to PRfolio</Link>
      </div>
    </main>
  );
}


import { useEffect, useState } from 'react';
import './Documents.css';

const API = 'http://localhost:5000/api/agent';

function Documents({ onOpenAgent }) {
  const [documents, setDocuments] = useState([]);
  const [search, setSearch] = useState('');
  const [type, setType] = useState('All');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');

  async function loadDocuments() {
    setLoading(true);
    setError('');

    try {
      const response = await fetch(`${API}/documents`);
      const data = await response.json();

      if (!response.ok) {
        throw new Error(
          data.message || 'Unable to load documents'
        );
      }

      setDocuments(data.documents || []);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    const controller = new AbortController();

    async function fetchInitialDocuments() {
      try {
        const response = await fetch(`${API}/documents`, {
          signal: controller.signal,
        });

        const data = await response.json();

        if (!response.ok) {
          throw new Error(
            data.message || 'Unable to load documents'
          );
        }

        if (!controller.signal.aborted) {
          setDocuments(data.documents || []);
        }
      } catch (err) {
        if (!controller.signal.aborted) {
          setError(err.message);
        }
      } finally {
        if (!controller.signal.aborted) {
          setLoading(false);
        }
      }
    }

    fetchInitialDocuments();

    return () => controller.abort();
  }, []);

  async function deleteDocument(id) {
    const confirmed = window.confirm(
      'Delete this document record? This will not undo previously completed agent actions.'
    );

    if (!confirmed) return;

    setError('');
    setMessage('');

    try {
      const response = await fetch(
        `${API}/documents/${id}`,
        { method: 'DELETE' }
      );

      const data = await response.json();

      if (!response.ok) {
        throw new Error(
          data.message || 'Unable to delete document'
        );
      }

      setDocuments(previous =>
        previous.filter(doc => doc.id !== id)
      );

      setMessage('Document record deleted successfully.');
    } catch (err) {
      setError(err.message);
    }
  }

  function getExtractedData(doc) {
    if (doc.extractedData) {
      return doc.extractedData;
    }

    try {
      return JSON.parse(doc.extractedDataJson || '{}');
    } catch {
      return {};
    }
  }

  function formatDate(value) {
    if (!value) return 'Not available';

    const date = new Date(value);

    return Number.isNaN(date.getTime())
      ? value
      : date.toLocaleString('en-IN');
  }

  function formatSize(bytes) {
    if (bytes == null) return 'Unknown size';

    if (bytes < 1024) {
      return `${bytes} B`;
    }

    return `${(bytes / 1024).toFixed(1)} KB`;
  }

  const documentTypes = [
    ...new Set(
      documents.map(doc => doc.docType).filter(Boolean)
    ),
  ];

  const filteredDocuments = documents.filter(doc => {
    const query = search.toLowerCase();

    const matchesSearch = [
      doc.filename,
      doc.docType,
      doc.summary,
    ].some(value =>
      String(value || '').toLowerCase().includes(query)
    );

    const matchesType =
      type === 'All' || doc.docType === type;

    return matchesSearch && matchesType;
  });

  const totalSize = documents.reduce(
    (sum, doc) => sum + (Number(doc.sizeBytes) || 0),
    0
  );

  return (
    <div className="documents-page">

      <section className="documents-hero">

        <span>INTELLIGENT DOCUMENT MANAGEMENT</span>

        <h1>My Documents</h1>

        <p>
          Manage documents analysed by LifePilot AI
          and explore extracted information.
        </p>

        <button
          className="documents-upload-btn"
          onClick={onOpenAgent}
        >
          + Process New Document
        </button>

      </section>

      <div className="documents-stats">

        <div className="documents-stat">
          <small>Total Documents</small>
          <h2>{documents.length}</h2>
        </div>

        <div className="documents-stat">
          <small>Document Types</small>
          <h2>{documentTypes.length}</h2>
        </div>

        <div className="documents-stat">
          <small>Original Document Size</small>
          <h2>{formatSize(totalSize)}</h2>
        </div>

      </div>

      <section className="documents-panel">

        <div className="documents-heading">

          <div>
            <h2>Document Library</h2>
            <p>
              {filteredDocuments.length} documents found
            </p>
          </div>

          <button
            className="documents-secondary-btn"
            onClick={loadDocuments}
          >
            ↻ Refresh
          </button>

        </div>

        <div className="documents-filters">

          <input
            type="search"
            placeholder="Search documents..."
            aria-label="Search documents"
            value={search}
            onChange={e => setSearch(e.target.value)}
          />

          <select
            aria-label="Document type"
            value={type}
            onChange={e => setType(e.target.value)}
          >
            <option value="All">All Types</option>

            {documentTypes.map(item => (
              <option key={item} value={item}>
                {item}
              </option>
            ))}

          </select>

        </div>

        {error && (
          <div className="documents-error">
            {error}
          </div>
        )}

        {message && (
          <div className="documents-message">
            {message}
          </div>
        )}

        {loading ? (
          <p>Loading documents...</p>
        ) : filteredDocuments.length === 0 ? (
          <div className="documents-empty">

            <div>📂</div>

            <h3>No documents found</h3>

            <p>
              Process a document using the AI Agent
              or change your search filters.
            </p>

          </div>
        ) : (
          <div className="documents-grid">

            {filteredDocuments.map(doc => {
              const extracted = getExtractedData(doc);

              return (
                <article
                  className="document-card"
                  key={doc.id}
                >

                  <div className="document-top">

                    <div className="document-icon">
                      📄
                    </div>

                    <span className="document-status">
                      {doc.status || 'Recorded'}
                    </span>

                  </div>

                  <h3>
                    {doc.filename || 'Unnamed document'}
                  </h3>

                  <span className="document-type">
                    {doc.docType || 'Unknown type'}
                  </span>

                  <p className="document-summary">
                    {doc.summary ||
                      'No summary available.'}
                  </p>

                  <div className="document-info">

                    <div>
                      <small>File Size</small>
                      <strong>
                        {formatSize(doc.sizeBytes)}
                      </strong>
                    </div>

                    <div>
                      <small>Amount</small>
                      <strong>
                        {extracted.amount != null
                          ? `${extracted.currency || ''} ${extracted.amount}`
                          : 'Not available'}
                      </strong>
                    </div>

                    <div>
                      <small>Deadline</small>
                      <strong>
                        {extracted.dueDate ||
                          'Not available'}
                      </strong>
                    </div>

                    <div>
                      <small>Priority</small>
                      <strong>
                        {extracted.priority ||
                          'Not available'}
                      </strong>
                    </div>

                  </div>

                  <details className="document-details">

                    <summary>
                      View Extracted Information
                    </summary>

                    <pre>
                      {JSON.stringify(extracted, null, 2)}
                    </pre>

                  </details>

                  <div className="document-footer">

                    <small>
                      {formatDate(doc.createdAt)}
                    </small>

                    <button
                      className="document-delete-btn"
                      onClick={() =>
                        deleteDocument(doc.id)
                      }
                    >
                      Delete
                    </button>

                  </div>

                </article>
              );
            })}

          </div>
        )}

      </section>

      <section className="documents-privacy">

        <h3>🛡️ Document Privacy</h3>

        <p>
          This library displays document metadata and
          extracted information from the local database.
          Original document text may not be retained,
          depending on your storage preferences.
        </p>

        <p>
          A processed document record does not necessarily
          mean that its proposed action was approved
          or completed.
        </p>

      </section>

    </div>
  );
}

export default Documents;

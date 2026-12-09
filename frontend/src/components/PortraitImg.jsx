import React, { useState } from 'react';

/**
 * A leader portrait that degrades to initials when the image file is missing.
 * Portraits are dropped into /public with the deployment (see
 * config/partyMedia.js); until then the UI shows the leader's initials on a
 * neutral disc instead of a broken image.
 */
const initialsOf = (alt = '') => {
  const name = String(alt).split(' — ')[0].replace(/[^A-Za-z.\s]/g, ' ');
  const parts = name.split(/[\s.]+/).filter(Boolean);
  if (!parts.length) return '?';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
};

const PortraitImg = ({ src, alt, className = '', fallbackClassName = '', ...rest }) => {
  const [failed, setFailed] = useState(!src);
  if (failed) {
    return (
      <div
        role="img"
        aria-label={alt}
        title={alt}
        className={`${className} flex items-center justify-center bg-slate-700 text-white font-bold select-none ${fallbackClassName}`}
        style={{ containerType: 'size' }}
      >
        <span style={{ fontSize: '38cqmin', lineHeight: 1 }}>{initialsOf(alt)}</span>
      </div>
    );
  }
  return (
    <img
      src={src}
      alt={alt}
      referrerPolicy="no-referrer"
      className={className}
      onError={() => setFailed(true)}
      {...rest}
    />
  );
};

export default PortraitImg;

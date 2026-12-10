import React from 'react';
import { getBankInfo } from '@shared/banks';

interface BankLogoProps {
  slug: string | null | undefined;
  size?: 'sm' | 'md' | 'lg';
}

export function BankLogo({ slug, size = 'md' }: BankLogoProps) {
  const bank = getBankInfo(slug);
  const px = size === 'sm' ? 28 : size === 'lg' ? 44 : 36;

  function renderEmblem() {
    switch (bank.emblem) {
      case 'nubank':
        return (
          <svg viewBox="0 0 36 36" width={px} height={px} aria-hidden="true">
            <rect width="36" height="36" fill={bank.bgColor} />
            <path d="M8.5 23.5v-8a3.2 3.2 0 0 1 6.4 0v8m-6.4-6.2c.6-2.4 2.2-3.3 3.7-3.3 2 0 3.7 1.4 3.7 4v5.5M20 13.5v6.2a3.3 3.3 0 0 0 6.6 0v-6.2" fill="none" stroke={bank.fgColor} strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        );
      case 'itau':
        return (
          <svg viewBox="0 0 36 36" width={px} height={px} aria-hidden="true">
            <rect width="36" height="36" fill={bank.bgColor} />
            <rect x="4" y="4" width="28" height="28" rx="6" fill={bank.accentColor ?? '#003399'} />
            <text x="18" y="22.5" textAnchor="middle" fill="#FFD100" fontWeight="800" fontSize="10.5" fontFamily="Segoe UI, Inter, sans-serif">Itaú</text>
          </svg>
        );
      case 'bradesco':
        return (
          <svg viewBox="0 0 36 36" width={px} height={px} aria-hidden="true">
            <rect width="36" height="36" fill={bank.bgColor} />
            <path d="M9 24.5c2.2-5 5.4-8.5 9-10.5 3.6 2 6.8 5.5 9 10.5M18 14v11.5M13.5 18.5c1.5-2.5 3-4 4.5-5 1.5 1 3 2.5 4.5 5" fill="none" stroke={bank.fgColor} strokeWidth="2.3" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        );
      case 'bb':
        return (
          <svg viewBox="0 0 36 36" width={px} height={px} aria-hidden="true">
            <rect width="36" height="36" fill={bank.bgColor} />
            <path d="M18 7l9.5 6.8L18 20.6 8.5 13.8 18 7Zm0 8.4l9.5 6.8L18 29 8.5 22.2 18 15.4Z" fill="none" stroke={bank.fgColor} strokeWidth="2.4" strokeLinejoin="round" />
          </svg>
        );
      case 'caixa':
        return (
          <svg viewBox="0 0 36 36" width={px} height={px} aria-hidden="true">
            <rect width="36" height="36" fill={bank.bgColor} />
            <path d="M10 11l6.5 7L10 25h4.2l4.3-4.8L14.2 11H10Z" fill="#FFFFFF" />
            <path d="M26 11l-6.5 7L26 25h-4.2l-4.3-4.8L21.8 11H26Z" fill={bank.accentColor ?? '#F39200'} />
          </svg>
        );
      case 'santander':
        return (
          <svg viewBox="0 0 36 36" width={px} height={px} aria-hidden="true">
            <rect width="36" height="36" fill={bank.bgColor} />
            <path d="M18 8c-2 3.2 2.2 5.2.8 8.4-1.2 2.5-5.8 3.2-5.8 7 0 2.7 2.4 4.6 5 4.6 3.5 0 6-2.3 6-5.4 0-3-2.5-4.8-1.5-8.2.5-1.7-1.6-4.2-4.5-6.4Z" fill={bank.fgColor} />
          </svg>
        );
      case 'inter':
        return (
          <svg viewBox="0 0 36 36" width={px} height={px} aria-hidden="true">
            <rect width="36" height="36" fill={bank.bgColor} />
            <text x="18" y="22" textAnchor="middle" fill={bank.fgColor} fontWeight="800" fontSize="10.5" letterSpacing="-0.3" fontFamily="Segoe UI, Inter, sans-serif">inter</text>
          </svg>
        );
      case 'c6':
        return (
          <svg viewBox="0 0 36 36" width={px} height={px} aria-hidden="true">
            <rect width="36" height="36" fill={bank.bgColor} />
            <text x="18" y="23" textAnchor="middle" fill={bank.fgColor} fontWeight="700" fontSize="14" letterSpacing="-0.5" fontFamily="Segoe UI, Inter, sans-serif">C6</text>
          </svg>
        );
      case 'btg':
        return (
          <svg viewBox="0 0 36 36" width={px} height={px} aria-hidden="true">
            <rect width="36" height="36" fill={bank.bgColor} />
            <text x="18" y="22" textAnchor="middle" fill={bank.fgColor} fontWeight="700" fontSize="10.5" letterSpacing="0.4" fontFamily="Segoe UI, Inter, sans-serif">BTG</text>
          </svg>
        );
      case 'mercado-pago':
        return (
          <svg viewBox="0 0 36 36" width={px} height={px} aria-hidden="true">
            <rect width="36" height="36" fill={bank.bgColor} />
            <ellipse cx="18" cy="18" rx="11.5" ry="7.8" fill="none" stroke={bank.fgColor} strokeWidth="2.2" />
            <path d="M12.5 18.2c1.8-2.2 3.8-2.2 5.5 0 1.7 2.2 3.7 2.2 5.5 0" fill="none" stroke={bank.fgColor} strokeWidth="2.2" strokeLinecap="round" />
          </svg>
        );
      case 'pagbank':
        return (
          <svg viewBox="0 0 36 36" width={px} height={px} aria-hidden="true">
            <rect width="36" height="36" fill={bank.bgColor} />
            <circle cx="15" cy="18" r="6.5" fill="none" stroke={bank.accentColor ?? '#FFD600'} strokeWidth="2.8" />
            <circle cx="21" cy="18" r="6.5" fill="none" stroke={bank.fgColor} strokeWidth="2.4" />
          </svg>
        );
      case 'cora':
        return (
          <svg viewBox="0 0 36 36" width={px} height={px} aria-hidden="true">
            <rect width="36" height="36" fill={bank.bgColor} />
            <path d="M23.5 13.5a7.5 7.5 0 1 0 0 9" fill="none" stroke={bank.fgColor} strokeWidth="3.2" strokeLinecap="round" />
          </svg>
        );
      case 'stone':
        return (
          <svg viewBox="0 0 36 36" width={px} height={px} aria-hidden="true">
            <rect width="36" height="36" fill={bank.bgColor} />
            <path d="M12 22.5c0-5 2.7-9.5 6-11.5 3.3 2 6 6.5 6 11.5a6 6 0 0 1-12 0Z" fill="none" stroke={bank.fgColor} strokeWidth="2.6" strokeLinejoin="round" />
          </svg>
        );
      case 'infinitepay':
        return (
          <svg viewBox="0 0 36 36" width={px} height={px} aria-hidden="true">
            <rect width="36" height="36" fill={bank.bgColor} />
            <path d="M13 21.5a3.5 3.5 0 1 1 0-7c2.4 0 3.6 3.5 5 3.5s2.6-3.5 5-3.5a3.5 3.5 0 1 1 0 7c-2.4 0-3.6-3.5-5-3.5s-2.6 3.5-5 3.5Z" fill="none" stroke={bank.fgColor} strokeWidth="2.4" />
          </svg>
        );
      case 'sicredi':
        return (
          <svg viewBox="0 0 36 36" width={px} height={px} aria-hidden="true">
            <rect width="36" height="36" fill={bank.bgColor} />
            <path d="M18 9l3.2 5.5H14.8L18 9Zm0 18l-3.2-5.5h6.4L18 27ZM9 18l5.5-3.2v6.4L9 18Zm18 0l-5.5 3.2v-6.4L27 18Z" fill={bank.fgColor} />
          </svg>
        );
      case 'sicoob':
        return (
          <svg viewBox="0 0 36 36" width={px} height={px} aria-hidden="true">
            <rect width="36" height="36" fill={bank.bgColor} />
            <path d="M18 9l9.5 16.5H8.5L18 9Z" fill="none" stroke={bank.fgColor} strokeWidth="2.6" strokeLinejoin="round" />
            <circle cx="18" cy="20" r="2.6" fill="#FFFFFF" />
          </svg>
        );
      case 'wise':
        return (
          <svg viewBox="0 0 36 36" width={px} height={px} aria-hidden="true">
            <rect width="36" height="36" fill={bank.bgColor} />
            <path d="M13 11h12l-3.6 5.5 3.6 5.5h-9.2l2.4-3.8-4.2-3.4L16.5 11" fill="none" stroke={bank.fgColor} strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        );
      case 'binance':
        return (
          <svg viewBox="0 0 36 36" width={px} height={px} aria-hidden="true">
            <rect width="36" height="36" fill={bank.bgColor} />
            <path d="M18 8.5l4.4 4.4-2.1 2.1L18 12.7 15.7 15l-2.1-2.1L18 8.5Zm0 19l-4.4-4.4 2.1-2.1 2.3 2.3 2.3-2.3 2.1 2.1L18 27.5ZM9.5 18l2.2-2.2 2.2 2.2-2.2 2.2L9.5 18Zm17 0-2.2 2.2-2.2-2.2 2.2-2.2 2.2 2.2ZM18 15.5l2.5 2.5-2.5 2.5-2.5-2.5L18 15.5Z" fill={bank.fgColor} />
          </svg>
        );
      case 'ifood':
        return (
          <svg viewBox="0 0 36 36" width={px} height={px} aria-hidden="true">
            <rect width="36" height="36" fill={bank.bgColor} />
            <text x="18" y="20" textAnchor="middle" fill={bank.fgColor} fontWeight="800" fontSize="11.5" fontFamily="Segoe UI, Inter, sans-serif">iFood</text>
            <path d="M11 23.5c3.5 2.8 10.5 2.8 14 0" fill="none" stroke={bank.fgColor} strokeWidth="2.2" strokeLinecap="round" />
          </svg>
        );
      case 'cash':
        return (
          <svg viewBox="0 0 36 36" width={px} height={px} aria-hidden="true">
            <rect width="36" height="36" fill={bank.bgColor} />
            <rect x="7" y="11" width="22" height="14" rx="2.5" fill="none" stroke={bank.fgColor} strokeWidth="2.2" />
            <circle cx="18" cy="18" r="3" fill="none" stroke={bank.fgColor} strokeWidth="2.1" />
          </svg>
        );
      default: {
        const fontSize = bank.monogram.length >= 4 ? 9.5 : bank.monogram.length === 3 ? 10.5 : 13;
        return (
          <svg viewBox="0 0 36 36" width={px} height={px} aria-hidden="true">
            <rect width="36" height="36" fill={bank.bgColor} />
            <text
              x="18"
              y="22.5"
              textAnchor="middle"
              fill={bank.fgColor}
              fontWeight="700"
              fontSize={fontSize}
              fontFamily="Segoe UI, Inter, sans-serif"
            >
              {bank.monogram}
            </text>
          </svg>
        );
      }
    }
  }

  return (
    <span className={`bank-badge ${size !== 'md' ? size : ''}`} title={bank.name}>
      {renderEmblem()}
    </span>
  );
}

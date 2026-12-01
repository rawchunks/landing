import React from 'react';

export interface Props {
  children: React.ReactNode;
  variant?: 'primary' | 'secondary' | 'accent' | 'warning' | 'muted';
  clickable?: boolean;
  active?: boolean;
  onClick?: () => void;
  className?: string;
  style?: React.CSSProperties;
}

export const Badge: React.FC<Props> = ({
  children,
  variant = 'primary',
  clickable = false,
  active = false,
  onClick,
  className = '',
  style,
}) => {
  const classes = [
    'cyber-badge',
    `cyber-badge-${variant}`,
    active ? 'active' : '',
    clickable ? 'cyber-badge-clickable' : '',
    className,
  ]
    .filter(Boolean)
    .join(' ');

  return (
    <span onClick={clickable ? onClick : undefined} className={classes} style={style}>
      {children}
    </span>
  );
};

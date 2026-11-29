import {
  File,
  FileArchive,
  FileAudio,
  FileCode2,
  FileImage,
  FileText,
  FileVideo,
  Package,
} from 'lucide-react';
import type { DownloadCategory } from '../../types';

interface FileTypeIconProps {
  category: DownloadCategory;
  filename?: string;
  size?: number;
  className?: string;
}

export function FileTypeIcon({
  category,
  filename = '',
  size = 18,
  className = '',
}: FileTypeIconProps) {
  const lower = filename.toLowerCase();

  const Icon = (() => {
    if (/\.(json|ts|tsx|js|rs|py|yml|yaml|toml|xml|sh|ps1)$/i.test(lower)) {
      return FileCode2;
    }
    switch (category) {
      case 'archives':
        return FileArchive;
      case 'video':
        return FileVideo;
      case 'audio':
        return FileAudio;
      case 'images':
        return FileImage;
      case 'software':
        return Package;
      case 'documents':
        return FileText;
      case 'other':
      default:
        return File;
    }
  })();

  return (
    <Icon
      size={size}
      strokeWidth={1.6}
      className={className}
      style={{ color: 'var(--text-secondary)', flexShrink: 0 }}
    />
  );
}

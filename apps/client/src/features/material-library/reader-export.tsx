import type { MaterialVersionFile, MaterialVersionDetailDto } from '@study/contracts';
import { DownloadIcon } from '@study/icons';
import { Button, downloadFile, ErrorState, MaterialLibrary, SelectControl } from '@study/ui';
import { useState } from 'react';

import { orpc } from '#client/lib/api/index.ts';
import { useI18n } from '#client/lib/i18n.tsx';
import { useWorkspacePreferences } from '#client/lib/study-client/workspace-preferences.queries.ts';

const exportOmissionLabels = {
  image_not_embedded: 'ExportOmitImage',
  unsafe_link: 'ExportOmitLink',
  math_not_rendered: 'ExportOmitMath',
  metadata_sidecar: 'ExportOmitMetadata',
  csv_structure: 'ExportOmitCsv',
  source_fidelity: 'ExportOmitSource'
} as const;

type Omission = MaterialVersionFile['omissions'][number];

/** Serializers supported by retained material versions. */
const formats = ['aid_json', 'csv'] as const;

type Format = (typeof formats)[number];

const formatLabels = { aid_json: 'ExportAidJson', csv: 'ExportCsv' } as const;

/** Downloads a supported format and reports the exact omissions returned by its serializer. */
export function ReaderExport({ version }: { version: MaterialVersionDetailDto }) {
  const { t } = useI18n();
  const preferences = useWorkspacePreferences();
  const [omissions, setOmissions] = useState<readonly Omission[]>([]);
  const [selected, setSelected] = useState<Format>();
  const [status, setStatus] = useState<'idle' | 'busy' | 'failed' | 'omissions'>('idle');
  const preferred = selected ?? preferences.defaultExportFormat;
  const format = formats.find((item) => item === preferred) ?? formats[0];

  return (
    <MaterialLibrary.ExportActions>
      <SelectControl
        label={t('ExportFormat')}
        value={format}
        options={formats.map((item) => ({ value: item, label: t(formatLabels[item]) }))}
        disabled={status === 'busy'}
        onValueChange={(value) => {
          const valid = formats.find((item) => item === value);

          if (valid) setSelected(valid);
        }}
      />
      <Button
        variant="ghost"
        disabled={status === 'busy'}
        aria-label={t('ExportDownload')}
        onClick={async () => {
          setStatus('busy');

          try {
            const result = await orpc.materials.exportMaterialVersion.call({
              id: version.id,
              format
            });

            downloadFile(
              result.filename,
              new Blob([new Uint8Array(result.bytes)], { type: result.mediaType })
            );
            setOmissions(result.omissions);
            setStatus(result.omissions.length ? 'omissions' : 'idle');
          } catch {
            setStatus('failed');
          }
        }}
      >
        <DownloadIcon size={16} aria-hidden="true" />
        {t('ExportDownload')}
      </Button>
      {status === 'failed' && (
        <ErrorState title={t('ErrorStateTitle')} description={t('ExportFailed')} />
      )}
      {status === 'omissions' && (
        <MaterialLibrary.ExportStatus role="status">
          {[...new Set(omissions.map((item) => item.code))]
            .map((code) => t(exportOmissionLabels[code]))
            .join(' ')}
        </MaterialLibrary.ExportStatus>
      )}
    </MaterialLibrary.ExportActions>
  );
}

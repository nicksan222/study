import { DownloadIcon } from '@study/icons';
import type { MaterialVersionDetailDto } from '@study/server/api';
import { Button, downloadFile, ErrorState, MaterialLibrary, SelectControl } from '@study/ui';
import { useState } from 'react';

import { orpc } from '#client/lib/api/index.ts';
import { useI18n } from '#client/lib/i18n.tsx';
import { useWorkspacePreferences } from '#client/lib/workspace-preferences.queries.ts';

/** Serializers supported by retained material versions. */
const formats = ['aid_json', 'csv'] as const;

type Format = (typeof formats)[number];

const formatLabels = { aid_json: 'ExportAidJson', csv: 'ExportCsv' } as const;

/** Downloads a supported format and reports the exact omissions returned by its serializer. */
export function ReaderExport({ version }: { version: MaterialVersionDetailDto }) {
  const { t } = useI18n();
  const preferences = useWorkspacePreferences();
  const [selected, setSelected] = useState<Format>();
  const [status, setStatus] = useState<'idle' | 'busy' | 'failed' | 'omissions'>('idle');
  const format = selected ?? preferences.defaultExportFormat;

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
          {t('ExportOmitCsv')}
        </MaterialLibrary.ExportStatus>
      )}
    </MaterialLibrary.ExportActions>
  );
}

import { DownloadIcon } from '@study/icons';
import type { MaterialVersionDetailDto } from '@study/server/api';
import { Button, downloadFile, ErrorState, MaterialLibrary, SelectControl } from '@study/ui';
import { useState } from 'react';

import { orpc } from '#client/lib/api/index.ts';
import { useI18n } from '#client/lib/i18n.tsx';
import { useWorkspacePreferences } from '#client/lib/workspace-preferences.queries.ts';

/** Serializers supported by retained material versions. */
export const exportFormats = ['aid_json', 'csv'] as const;

export type ExportFormat = (typeof exportFormats)[number];

export const exportFormatLabels = { aid_json: 'ExportAidJson', csv: 'ExportCsv' } as const;

/**
 * Downloads a version in a supported format and keeps the outcome, so the toolbar and the
 * reader's context menu share one export and one status report.
 */
export function useMaterialExport(version: MaterialVersionDetailDto) {
  const [status, setStatus] = useState<'idle' | 'busy' | 'failed' | 'omissions'>('idle');

  async function download(format: ExportFormat) {
    setStatus('busy');

    try {
      const result = await orpc.materials.exportMaterialVersion.call({ id: version.id, format });

      downloadFile(
        result.filename,
        new Blob([new Uint8Array(result.bytes)], { type: result.mediaType })
      );
      setStatus(result.omissions.length ? 'omissions' : 'idle');
    } catch {
      setStatus('failed');
    }
  }

  return { status, busy: status === 'busy', download };
}

export type MaterialExport = ReturnType<typeof useMaterialExport>;

/** Downloads a supported format and reports the exact omissions returned by its serializer. */
export function ReaderExport({ exporter }: { exporter: MaterialExport }) {
  const { t } = useI18n();
  const preferences = useWorkspacePreferences();
  const [selected, setSelected] = useState<ExportFormat>();
  const format = selected ?? preferences.defaultExportFormat;
  const { status } = exporter;

  return (
    <MaterialLibrary.ExportActions>
      <SelectControl
        label={t('ExportFormat')}
        value={format}
        options={exportFormats.map((item) => ({ value: item, label: t(exportFormatLabels[item]) }))}
        disabled={exporter.busy}
        onValueChange={(value) => {
          const valid = exportFormats.find((item) => item === value);

          if (valid) setSelected(valid);
        }}
      />
      <Button
        variant="ghost"
        disabled={exporter.busy}
        aria-label={t('ExportDownload')}
        onClick={() => void exporter.download(format)}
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

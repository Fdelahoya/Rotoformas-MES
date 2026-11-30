<?php
declare(strict_types=1);

require_once __DIR__ . '/vendor/autoload.php';
require_once __DIR__ . '/vendor/tecnickcom/tcpdf/tcpdf_barcodes_2d.php';

final class DecaPdfDocument extends TCPDF
{
    public function hideLibraryFooter(): void
    {
        $this->tcpdflink = false;
    }
}

function decaPdf(array $fields, array $labels, string $url, int $at, int $revision, int $previous, string $reason): string
{
    $pdf = new DecaPdfDocument('P', 'mm', 'A4', true, 'UTF-8');
    $pdf->hideLibraryFooter();
    $pdf->SetTitle('Documento electrónico de control administrativo');
    $pdf->SetCreator('MES Rotoformas');
    $pdf->setDocCreationTimestamp($at);
    $pdf->setDocModificationTimestamp($at);
    $pdf->setPrintHeader(false);
    $pdf->setPrintFooter(false);
    $pdf->SetMargins(17, 17, 17);
    $pdf->SetAutoPageBreak(true, 17);
    $pdf->AddPage();
    $pdf->SetTextColor(21, 38, 59);
    $pdf->SetFont('dejavusans', 'B', 25);
    $pdf->Cell(120, 13, 'DeCA', 0, 1);
    $pdf->SetTextColor(67, 85, 107);
    $pdf->SetFont('dejavusans', '', 10);
    $pdf->Cell(120, 6, 'Documento electrónico de control administrativo', 0, 1);
    $pdf->Cell(120, 6, 'Transporte de mercancías por carretera', 0, 1);
    $pdf->Ln(4);
    $date = (new DateTimeImmutable('@' . $at))->setTimezone(new DateTimeZone('Europe/Madrid'));
    $pdf->SetFont('dejavusans', '', 9);
    $pdf->Cell(120, 6, 'Emisión ' . $date->format('d/m/Y H:i:s T') . '  ·  Versión ' . $revision, 0, 1);
    $pdf->write2DBarcode($url, 'QRCODE,M', 148, 16, 44, 44, [
        'padding' => 4, 'fgcolor' => [0, 0, 0], 'bgcolor' => [255, 255, 255],
    ]);
    $pdf->SetY(63);

    $field = static fn(string $key): array => [$labels[$key][0], $fields[$key]];
    $transportDate = (new DateTimeImmutable($fields['transportDate']))->format('d/m/Y');
    decaPdfSection($pdf, 'Servicio', [[[$labels['transportDate'][0], $transportDate]]]);
    decaPdfSection($pdf, 'Cargador contractual', [
        [['Nombre o razón social', $fields['loaderName']], $field('loaderNif')],
        [$field('loaderAddress')],
    ]);
    decaPdfSection($pdf, 'Transportista efectivo y vehículo', [
        [['Nombre o razón social', $fields['carrierName']], $field('carrierNif')],
        [$field('plate'), $field('trailerPlate')],
        [$field('permit')],
    ]);
    decaPdfSection($pdf, 'Envío', [
        [$field('origin'), $field('destination')],
        [$field('goods')],
        [$field('weightKg'), $field('alternativeMeasure')],
    ]);
    decaPdfSection($pdf, 'Observaciones y reservas', [[['Observaciones', $fields['notes']]]]);
    if ($previous !== 0) {
        decaPdfSection($pdf, 'Corrección', [
            [['Documento interno sustituido', (string) $previous]],
            [['Motivo del cambio', $reason]],
        ]);
    }
    return $pdf->Output('', 'S');
}

function decaPdfSection(TCPDF $pdf, string $title, array $rows): void
{
    $left = 17;
    $width = 176;
    $gap = 8;
    $labelHeight = 5;
    $headingHeight = 11;
    $showTitle = true;

    foreach ($rows as $row) {
        $cells = array_values(array_filter($row, static fn(array $cell): bool => $cell[1] !== ''));
        if (!$cells) {
            continue;
        }
        $cellWidth = ($width - ($gap * (count($cells) - 1))) / count($cells);
        $pdf->SetFont('dejavusans', '', 10);
        $heights = array_map(static fn(array $cell): float => $pdf->getStringHeight($cellWidth, $cell[1]), $cells);
        $rowHeight = $labelHeight + max($heights) + 3;

        if ($pdf->GetY() + ($showTitle ? $headingHeight : 0) + $rowHeight > $pdf->getPageHeight() - 17) {
            $pdf->AddPage();
            $showTitle = true;
        }
        if ($showTitle) {
            $pdf->SetX($left);
            $pdf->SetFont('dejavusans', 'B', 12);
            $pdf->SetTextColor(21, 38, 59);
            $pdf->Cell($width, 6, $title, 0, 1);
            $pdf->SetDrawColor(181, 200, 220);
            $pdf->Line($left, $pdf->GetY() + 1, $left + $width, $pdf->GetY() + 1);
            $pdf->Ln($headingHeight - 6);
            $showTitle = false;
        }

        $y = $pdf->GetY();
        foreach ($cells as $index => [$label, $value]) {
            $x = $left + $index * ($cellWidth + $gap);
            $pdf->SetXY($x, $y);
            $pdf->SetFont('dejavusans', 'B', 8);
            $pdf->SetTextColor(67, 85, 107);
            $pdf->Cell($cellWidth, $labelHeight, $label);
            $pdf->SetXY($x, $y + $labelHeight);
            $pdf->SetFont('dejavusans', '', 10);
            $pdf->SetTextColor(21, 38, 59);
            $pdf->MultiCell($cellWidth, 0, $value, 0, 'L');
        }
        $pdf->SetY($y + $rowHeight);
    }
    if (!$showTitle) {
        $pdf->Ln(3);
    }
}

function decaQrSvg(string $url): string
{
    $code = new TCPDF2DBarcode($url, 'QRCODE,M');
    $matrix = $code->getBarcodeArray();
    $side = $matrix['num_cols'] + 8;
    $path = '';
    foreach ($matrix['bcode'] as $y => $row) {
        foreach ($row as $x => $dark) {
            if ($dark) {
                $path .= 'M' . ($x + 4) . ' ' . ($y + 4) . 'h1v1h-1z';
            }
        }
    }
    return '<svg xmlns="http://www.w3.org/2000/svg" width="320" height="320" viewBox="0 0 '
        . $side . ' ' . $side . '" shape-rendering="crispEdges">'
        . '<rect width="100%" height="100%" fill="#fff"/><path d="' . $path . '"/></svg>';
}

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
    $pdf->SetFont('dejavusans', 'B', 19);
    $pdf->MultiCell(125, 9, 'Documento electrónico de control administrativo', 0, 'L');
    $pdf->SetFont('dejavusans', '', 10);
    $pdf->Cell(125, 7, 'Transporte de mercancías por carretera · DeCA', 0, 1);
    $date = (new DateTimeImmutable('@' . $at))->setTimezone(new DateTimeZone('Europe/Madrid'));
    $pdf->Cell(125, 7, 'Emisión ' . $date->format('d/m/Y H:i:s T') . ' · Versión ' . $revision, 0, 1);
    $pdf->write2DBarcode($url, 'QRCODE,M', 148, 16, 44, 44, [
        'padding' => 4, 'fgcolor' => [0, 0, 0], 'bgcolor' => [255, 255, 255],
    ]);
    $pdf->SetY(65);
    foreach ($fields as $key => $value) {
        if ($value !== '') {
            decaPdfField($pdf, $labels[$key][0], $key === 'transportDate'
                ? (new DateTimeImmutable($value))->format('d/m/Y') : $value);
        }
    }
    if ($previous !== 0) {
        decaPdfField($pdf, 'Motivo del cambio · Sustituye al documento interno ' . $previous, $reason);
    }
    return $pdf->Output('', 'S');
}

function decaPdfField(TCPDF $pdf, string $label, string $value): void
{
    $pdf->SetFont('dejavusans', '', 10);
    $height = $pdf->getStringHeight(176, $value) + 9;
    if ($pdf->GetY() + $height > 280) {
        $pdf->AddPage();
    }
    $pdf->SetFont('dejavusans', 'B', 9);
    $pdf->Cell(0, 5, $label, 0, 1);
    $pdf->SetFont('dejavusans', '', 10);
    $pdf->MultiCell(0, 5, $value, 0, 'L');
    $pdf->Ln(2);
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

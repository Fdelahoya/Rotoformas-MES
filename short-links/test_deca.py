"""DeCA HTTP integration with generated PDFs and synthetic shipment data."""
from datetime import datetime, timedelta, timezone
from hashlib import sha256
from urllib.parse import urlsplit
import json
import shutil
import subprocess
import unittest
from uuid import uuid4

import test_service

DECA_TOKEN = '0' * 64


class DecaTests(unittest.TestCase):
    def setUp(self):
        self.service = test_service.ServiceTests()
        self.service.php_options = []
        self.service.setUp()
        self.addCleanup(self.service.tearDown)
        self.private = self.service.root / 'rotoformas-deca-private'
        self.private.mkdir(mode=0o700)
        digest = sha256(DECA_TOKEN.encode()).hexdigest()
        (self.private / 'config.php').write_text(f"<?php return ['token_sha256' => '{digest}'];")
        shutil.copytree(test_service.SOURCE / 'deca', self.service.public / 'deca')
        self.issue_path = '/api/deca/issue'
        self.shipment = {
            'requestId': uuid4().hex,
            'previousId': 0,
            'beforeStart': True,
            'actor': 'pruebas@rotoformas.com',
            'fields': {
                'loaderName': 'Empresa de pruebas',
                'loaderNif': 'B00000000',
                'loaderAddress': 'Calle de prueba, 1',
                'carrierName': 'Transportes de prueba',
                'carrierNif': 'B11111111',
                'origin': 'Cadrete (Zaragoza)',
                'destination': 'Prueba de expedición',
                'goods': 'Piezas plásticas de ensayo',
                'weightKg': '20,125',
                'transportDate': (datetime.now(timezone.utc).date() + timedelta(days=2)).isoformat(),
                'plate': '1234 ABC',
                'articulated': 'yes',
                'trailerPlate': 'R1234ABC',
                'specialPermit': 'yes',
                'permit': 'AUTORIZACIÓN-DE-PRUEBA',
                'notes': 'Información ficticia para verificar la generación PDF.',
            },
        }

    def request(self, path, data=None, method='POST', token=DECA_TOKEN):
        return self.service.request(method, path, data, token)

    def api(self, path, data):
        status, _, body = self.request(path, data)
        self.assertEqual(status, 200, body)
        result = json.loads(body)
        self.assertTrue(result['ok'])
        return result['result']

    def test_issue_and_get_exact_download(self):
        for token in (None, test_service.TOKEN):
            self.assertEqual(self.request(self.issue_path, self.shipment, token=token)[0], 401)
        self.assertFalse((self.private / 'documents.sqlite3').exists())
        record = self.api(self.issue_path, self.shipment)
        self.assertEqual(record, self.api(self.issue_path, self.shipment))
        self.assertRegex(record['url'], r'^https://qr\.rotoformas\.com/deca/[a-f0-9]{48}\.pdf$')
        path = urlsplit(record['url']).path
        status, headers, pdf = self.request(path, method='GET', token=None)
        self.assertEqual(status, 200)
        self.assertEqual(headers['Content-Type'], 'application/pdf')
        self.assertEqual(headers['Content-Disposition'], 'inline; filename="DeCA.pdf"')
        self.assertNotIn('Location', headers)
        self.assertTrue(pdf.startswith(b'%PDF-'))
        self.assertLessEqual(len(pdf), 5000000)
        self.assertRegex(pdf, rb"/CreationDate\s*\(D:\d{14}")
        self.assertRegex(pdf, rb"/ModDate\s*\(D:\d{14}")
        download_status, download_headers, saved_pdf = self.request(path + '/download', method='GET', token=None)
        self.assertEqual(download_status, 200)
        self.assertEqual(download_headers['Content-Disposition'], 'attachment; filename="DeCA.pdf"')
        self.assertEqual(saved_pdf, pdf)
        self.assertEqual(self.request(path, method='HEAD', token=None)[2], b'')
        self.assertEqual(self.request('/deca/' + 'a' * 48 + '.pdf', method='GET', token=None)[0], 404)
        self.assertEqual(self.request('/deca/', method='GET', token=None)[0], 404)
        self.assertEqual(self.request('/api/deca/list', {'beforeId': 0}, token=None)[0], 401)
        self.assertEqual(self.request('/api/deca/detail', {'id': record['id']}, token=None)[0], 401)
        detail = self.api('/api/deca/detail', {'id': record['id']})
        self.assertEqual(detail['fields']['weightKg'], '20.125')
        self.assertTrue(detail['qr'].startswith('<svg '))

        if shutil.which('pdftotext'):
            extracted = subprocess.check_output(['pdftotext', '-', '-'], input=pdf).decode()
            for data in ('Piezas plásticas de ensayo', '20.125', 'R1234ABC', 'AUTORIZACIÓN-DE-PRUEBA'):
                self.assertIn(data, extracted)

        lot = self.service.register('Lote existente de ensayo')[1]
        self.assertEqual(self.request(urlsplit(lot['url']).path, method='GET', token=None)[0], 302)

    def test_validation_and_immutable_revision(self):
        fields = self.shipment['fields']
        for key, value in (('loaderNif', ''), ('trailerPlate', ''), ('permit', ''), ('transportDate', '2026-02-30'),
                           ('weightKg', '0'), ('alternativeMeasure', '12 bultos')):
            invalid = {**self.shipment, 'fields': {**fields, key: value}}
            self.assertEqual(self.request(self.issue_path, invalid)[0], 400, key)
        self.assertEqual(self.request(self.issue_path, {**self.shipment, 'beforeStart': False})[0], 400)
        first = self.api(self.issue_path, self.shipment)
        first_path = urlsplit(first['url']).path
        original = self.request(first_path, method='GET', token=None)[2]
        correction = {
            **self.shipment,
            'previousId': first['id'], 'requestId': uuid4().hex, 'changeReason': 'Cambio de vehículo',
            'beforeStart': False, 'fields': {**fields, 'plate': '5678 DEF'},
        }
        second = self.api(self.issue_path, correction)
        self.assertEqual(second['revision'], 2)
        self.assertNotEqual(second['url'], first['url'])
        self.assertEqual(self.request(first_path, method='GET', token=None)[2], original)
        self.assertEqual(self.request(self.issue_path, {**correction, 'requestId': uuid4().hex})[0], 409)
        self.assertEqual(self.request(self.issue_path, {**correction, 'changeReason': 'Otro motivo'})[0], 409)
        history = self.api('/api/deca/list', {'beforeId': 0})['items']
        self.assertEqual([record['id'] for record in history], [second['id'], first['id']])
        self.assertTrue(history[1]['replaced'])
        self.assertTrue(self.api(self.issue_path, self.shipment)['replaced'])
        if shutil.which('pdftotext'):
            revised = self.request(urlsplit(second['url']).path, method='GET', token=None)[2]
            extracted = subprocess.check_output(['pdftotext', '-', '-'], input=revised).decode()
            self.assertIn('Cambio de vehículo', extracted)
            self.assertIn('5678 DEF', extracted)

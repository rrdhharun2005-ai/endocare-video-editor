// eslint-disable-next-line import-js/no-extraneous-dependencies
import { describe, expect, it } from 'vitest';

import {
  buildLaunchUrl,
  findLaunchUrlInArgv,
  LaunchUrlError,
  parseLaunchUrl,
} from './launchUrl.ts';

describe('parseLaunchUrl', () => {
  it('reads the required identifiers', () => {
    const result = parseLaunchUrl(
      'endocare-editor://procedure?orderId=ORD-123&patientId=MRN-9',
    );

    expect(result.orderId).toBe('ORD-123');
    expect(result.patientId).toBe('MRN-9');
  });

  it('reads the optional display fields', () => {
    const result = parseLaunchUrl(
      'endocare-editor://procedure?orderId=O1&patientId=P1'
      + '&patientName=Doe%2C%20John&procedureType=Upper%20GI%20Endoscopy',
    );

    expect(result.patientName).toBe('Doe, John');
    expect(result.procedureType).toBe('Upper GI Endoscopy');
  });

  it('leaves optional fields undefined when absent', () => {
    const result = parseLaunchUrl(
      'endocare-editor://procedure?orderId=O1&patientId=P1',
    );

    expect(result.patientName).toBeUndefined();
    expect(result.procedureType).toBeUndefined();
  });

  it('accepts the slash-less spelling of the same URL', () => {
    // Which form Windows delivers depends on how the handler was registered,
    // so the parent app must not have to care.
    const withSlashes = parseLaunchUrl(
      'endocare-editor://procedure?orderId=O1&patientId=P1',
    );
    const withoutSlashes = parseLaunchUrl(
      'endocare-editor:procedure?orderId=O1&patientId=P1',
    );

    expect(withoutSlashes).toStrictEqual(withSlashes);
  });

  it('preserves identifiers that need percent-encoding', () => {
    const result = parseLaunchUrl(
      'endocare-editor://procedure?orderId=ORD%2F2026%2F001&patientId=P%201',
    );

    expect(result.orderId).toBe('ORD/2026/001');
    expect(result.patientId).toBe('P 1');
  });

  describe('rejects', () => {
    it('a missing orderId', () => {
      expect(() => parseLaunchUrl('endocare-editor://procedure?patientId=P1'))
        .toThrow(LaunchUrlError);
    });

    it('a missing patientId', () => {
      expect(() => parseLaunchUrl('endocare-editor://procedure?orderId=O1'))
        .toThrow(LaunchUrlError);
    });

    it('a blank identifier', () => {
      expect(() => parseLaunchUrl(
        'endocare-editor://procedure?orderId=%20%20&patientId=P1',
      )).toThrow(/orderId is missing/);
    });

    it('another application protocol', () => {
      // Any page in the hospital browser can navigate to a protocol URL.
      expect(() => parseLaunchUrl('file:///c:/windows/system32'))
        .toThrow(/Unexpected protocol/);
      expect(() => parseLaunchUrl(
        'evil-editor://procedure?orderId=O1&patientId=P1',
      )).toThrow(/Unexpected protocol/);
    });

    it('an unknown action', () => {
      expect(() => parseLaunchUrl(
        'endocare-editor://exportEverything?orderId=O1&patientId=P1',
      )).toThrow(/Unknown action/);
    });

    it('text that is not a URL', () => {
      expect(() => parseLaunchUrl('not a url')).toThrow(/Not a valid URL/);
    });

    it('an over-long field', () => {
      const long = 'a'.repeat(201);
      expect(() => parseLaunchUrl(
        `endocare-editor://procedure?orderId=${long}&patientId=P1`,
      )).toThrow(/longer than 200/);
    });

    it('control characters that would corrupt a log line', () => {
      expect(() => parseLaunchUrl(
        'endocare-editor://procedure?orderId=O1%0AFAKE%20LOG&patientId=P1',
      )).toThrow(/control characters/);
    });
  });

  it('is case-insensitive about the action only', () => {
    expect(parseLaunchUrl(
      'endocare-editor://PROCEDURE?orderId=O1&patientId=P1',
    ).orderId).toBe('O1');
  });
});

describe('findLaunchUrlInArgv', () => {
  it('finds the URL wherever Electron put it', () => {
    const argv = [
      String.raw`C:\Program Files\Endocare\Endocare.exe`,
      '--allow-file-access-from-files',
      'endocare-editor://procedure?orderId=O1&patientId=P1',
    ];

    expect(findLaunchUrlInArgv(argv))
      .toBe('endocare-editor://procedure?orderId=O1&patientId=P1');
  });

  it('returns undefined for an ordinary launch', () => {
    expect(findLaunchUrlInArgv(['Endocare.exe', 'some-video.mp4']))
      .toBeUndefined();
  });

  it('ignores a merely similar protocol', () => {
    expect(findLaunchUrlInArgv(['endocare-editor-evil://procedure']))
      .toBeUndefined();
  });
});

describe('buildLaunchUrl', () => {
  it('round-trips through parseLaunchUrl', () => {
    // The parent app builds these; this app parses them. If the two ever
    // disagree about encoding, the button breaks in production only.
    const request = {
      orderId: 'ORD/2026/001',
      patientId: 'MRN 123',
      patientName: 'Muñoz, José',
      procedureType: 'Upper GI Endoscopy',
    };

    expect(parseLaunchUrl(buildLaunchUrl(request))).toStrictEqual(request);
  });

  it('omits absent optional fields', () => {
    const url = buildLaunchUrl({ orderId: 'O1', patientId: 'P1' });

    expect(url).not.toContain('patientName');
    expect(url).not.toContain('procedureType');
  });
});

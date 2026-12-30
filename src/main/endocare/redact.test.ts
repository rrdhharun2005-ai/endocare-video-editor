// eslint-disable-next-line import-js/no-extraneous-dependencies
import { describe, expect, it } from 'vitest';

import { redactPatientIdentifiers } from './redact.js';

describe('redactPatientIdentifiers', () => {
  it('hides the MRN but keeps the rest of the path usable', () => {
    expect(redactPatientIdentifiers(String.raw`D:\media\mrn-000123\2026-12-30T10Z__a1b2\ugi\clip.mp4`))
      .toBe(String.raw`D:\media\mrn-[redacted]\2026-12-30T10Z__a1b2\ugi\clip.mp4`);
  });

  it('hides the patient name that follows the MRN', () => {
    expect(redactPatientIdentifiers('/media/mrn-000123__doe-john/ugi/clip.mp4'))
      .toBe('/media/mrn-[redacted]/ugi/clip.mp4');
  });

  it('hides every occurrence in one line, as a full ffmpeg command line has', () => {
    const line = 'ffmpeg -i /media/mrn-55__a-b/ugi/in.mp4 -c copy /media/mrn-55__a-b/ugi/out.mp4';
    const result = redactPatientIdentifiers(line);
    expect(result).toBe('ffmpeg -i /media/mrn-[redacted]/ugi/in.mp4 -c copy /media/mrn-[redacted]/ugi/out.mp4');
    expect(result).not.toContain('mrn-55');
  });

  it('hides a folder the HIS already prefixed, which storage.py does not prefix twice', () => {
    expect(redactPatientIdentifiers('/media/mrn-abc123/x')).toBe('/media/mrn-[redacted]/x');
  });

  it('is not defeated by upper case', () => {
    expect(redactPatientIdentifiers('/media/MRN-000123/x')).toBe('/media/mrn-[redacted]/x');
  });

  it('leaves text with no patient directory alone', () => {
    const line = String.raw`ffprobe -of json -show_format -i D:\Winter\demo-endoscopy.mp4`;
    expect(redactPatientIdentifiers(line)).toBe(line);
  });

  it('does not run on and swallow the rest of the path', () => {
    // The slug alphabet has no slash or backslash, so the match must stop at one.
    expect(redactPatientIdentifiers('/a/mrn-1/b/mrn-2/c')).toBe('/a/mrn-[redacted]/b/mrn-[redacted]/c');
  });

  it('handles an empty string', () => {
    expect(redactPatientIdentifiers('')).toBe('');
  });

  it('is not stateful between calls, which a reused global regex would be', () => {
    const line = '/media/mrn-7/x';
    expect(redactPatientIdentifiers(line)).toBe('/media/mrn-[redacted]/x');
    expect(redactPatientIdentifiers(line)).toBe('/media/mrn-[redacted]/x');
    expect(redactPatientIdentifiers(line)).toBe('/media/mrn-[redacted]/x');
  });
});

describe('redactPatientIdentifiers, on launch URLs', () => {
  it('hides the MRN and the name in a logged launch URL, keeping the order id', () => {
    const line = "second-instance { _: [ 'endocare-editor://procedure/?orderId=ORD-9&patientId=MRN987654&patientName=Test%20Patient&procedureType=UGI' ] }";
    const result = redactPatientIdentifiers(line);
    expect(result).not.toContain('MRN987654');
    expect(result).not.toContain('Test%20Patient');
    expect(result).toContain('orderId=ORD-9');
    expect(result).toContain('procedureType=UGI');
    expect(result).toContain('patientId=[redacted]');
    expect(result).toContain('patientName=[redacted]');
  });

  it('stops at the parameter separator and does not eat the rest of the URL', () => {
    expect(redactPatientIdentifiers('a?patientId=X1&b=2'))
      .toBe('a?patientId=[redacted]&b=2');
  });

  it('handles the parameter being last, with nothing after it', () => {
    expect(redactPatientIdentifiers('a?patientId=X1')).toBe('a?patientId=[redacted]');
  });

  it('handles an empty value', () => {
    expect(redactPatientIdentifiers('a?patientId=&b=2')).toBe('a?patientId=[redacted]&b=2');
  });

  it('is not defeated by case, which a HIS might vary', () => {
    expect(redactPatientIdentifiers('?PatientID=MRN1')).toContain('[redacted]');
    expect(redactPatientIdentifiers('?PatientID=MRN1')).not.toContain('MRN1');
  });

  it('leaves the order id alone, because a trace needs it', () => {
    expect(redactPatientIdentifiers('?orderId=ORD/2026/777')).toBe('?orderId=ORD/2026/777');
  });
});

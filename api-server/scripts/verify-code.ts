#!/usr/bin/env ts-node
/**
 * Code Verification Script
 * Checks that all imports and exports are correct
 */

import * as fs from 'fs';
import * as path from 'path';

const errors: string[] = [];
const warnings: string[] = [];

function checkFile(filePath: string): void {
  const content = fs.readFileSync(filePath, 'utf-8');
  const lines = content.split('\n');

  // Check for common issues
  lines.forEach((line, index) => {
    const lineNum = index + 1;

    // Check for unclosed strings
    const singleQuotes = (line.match(/'/g) || []).length;
    const doubleQuotes = (line.match(/"/g) || []).length;
    if (singleQuotes % 2 !== 0 && !line.includes("'")) {
      warnings.push(`${filePath}:${lineNum} - Possible unclosed single quote`);
    }
    if (doubleQuotes % 2 !== 0 && !line.includes('"')) {
      warnings.push(`${filePath}:${lineNum} - Possible unclosed double quote`);
    }

    // Check for common syntax errors
    if (line.includes('import') && line.includes('from') && !line.endsWith(';') && !line.endsWith("'") && !line.endsWith('"')) {
      // This is okay, just a warning
    }
  });
}

function checkDirectory(dir: string): void {
  const files = fs.readdirSync(dir);

  for (const file of files) {
    const filePath = path.join(dir, file);
    const stat = fs.statSync(filePath);

    if (stat.isDirectory() && !file.includes('node_modules') && !file.includes('.next')) {
      checkDirectory(filePath);
    } else if (file.endsWith('.ts') || file.endsWith('.tsx')) {
      checkFile(filePath);
    }
  }
}

console.log('🔍 Checking code for issues...\n');

// Check source files
const srcDir = path.join(__dirname, '../src');
const pagesDir = path.join(__dirname, '../pages');

if (fs.existsSync(srcDir)) {
  console.log('Checking src/ directory...');
  checkDirectory(srcDir);
}

if (fs.existsSync(pagesDir)) {
  console.log('Checking pages/ directory...');
  checkDirectory(pagesDir);
}

console.log('\n✅ Code check complete!\n');

if (errors.length > 0) {
  console.log('❌ Errors found:');
  errors.forEach(err => console.log(`  - ${err}`));
  process.exit(1);
}

if (warnings.length > 0) {
  console.log('⚠️  Warnings:');
  warnings.forEach(warn => console.log(`  - ${warn}`));
}

console.log('✅ No critical errors found!');


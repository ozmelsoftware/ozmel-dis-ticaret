<?php
declare(strict_types=1);

namespace App\Validator;

use App\Core\Validator;

final class ProjectionDecisionValidator extends Validator
{
    public function validate(array $input, bool $isCreate): static
    {
        // Ekle-ya-da-guncelle: dogal anahtar (order_id, sequence) her zaman gerekli.
        $this->required($input, 'orderId', 'Siparis')
             ->positiveInt($input, 'orderId', 'Siparis');
        $this->required($input, 'sequence', 'Sira')
             ->numeric($input, 'sequence', 'Sira');
        if ($isCreate && !array_key_exists('distribution', $input)) {
            $this->add('distribution', 'Dagilim gerekli');
        }
        // distribution bir nesne olmali; degerleri 0-100 arasi sayi. (Anahtarlarin gercek
        // is merkezi id'si olmasi DB gerektirir — Controller'da dogrulanir.)
        if (array_key_exists('distribution', $input)) {
            $d = $input['distribution'];
            if (!is_array($d)) {
                $this->add('distribution', 'Dagilim bir nesne olmali');
            } else {
                foreach ($d as $v) {
                    if (!is_numeric($v) || $v < 0 || $v > 100) {
                        $this->add('distribution', 'Dagilim degerleri 0-100 arasi sayi olmali');
                        break;
                    }
                }
            }
        }
        return $this;
    }
}
